package catalog

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"slices"
	"strconv"
	"strings"
	"sync"

	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Errors from the store.
var (
	// ErrNoCatalog: there is no catalog for the release, so its coverage
	// and models are unknown.
	ErrNoCatalog = errors.New("no catalog for the release")
	// ErrUnknownService: the release's catalog has no such service.
	ErrUnknownService = errors.New("no such service in the catalog")
	// ErrUnknownOperation: the service has no such operation.
	ErrUnknownOperation = errors.New("no such operation in the service")
	// ErrUnknownSchema: the service's model has no such schema.
	ErrUnknownSchema = errors.New("no such schema in the model")
)

// catalogFile is the name of each release's catalog in a product's catalogs.
const catalogFile = "catalog.json"

// Store reads the catalogs a product's driver ships. Each product's
// catalogs are a file system holding one folder per release version:
//
//	1.0.1046/catalog.json   the Catalog
//	1.0.1046/s3.json        the model.Service for s3, read on first use
//
// It is safe for concurrent use.
type Store struct {
	sources map[instance.Product]fs.FS

	mu       sync.Mutex
	catalogs map[instance.Release]*Catalog
	services map[serviceKey]*model.Service
}

type serviceKey struct {
	release instance.Release
	service model.ServiceID
}

// NewStore returns a store reading each product's catalogs from its file system.
func NewStore(sources map[instance.Product]fs.FS) *Store {
	return &Store{
		sources:  sources,
		catalogs: map[instance.Release]*Catalog{},
		services: map[serviceKey]*model.Service{},
	}
}

// Releases lists the product's releases that have a catalog, oldest first.
func (s *Store) Releases(product instance.Product) []instance.Release {
	source, found := s.sources[product]
	if !found {
		return nil
	}
	entries, err := fs.ReadDir(source, ".")
	if err != nil {
		return nil
	}
	var releases []instance.Release
	for _, entry := range entries {
		if entry.IsDir() {
			releases = append(releases, instance.Release{Product: product, Version: entry.Name()})
		}
	}
	slices.SortFunc(releases, func(a, b instance.Release) int {
		return compareVersions(a.Version, b.Version)
	})
	return releases
}

// compareVersions orders dotted versions number by number, so 1.0.1046
// comes after 1.0.987. A part that isn't a number compares as text.
func compareVersions(a, b string) int {
	aParts := strings.Split(a, ".")
	bParts := strings.Split(b, ".")
	for i := range min(len(aParts), len(bParts)) {
		aNumber, aErr := strconv.Atoi(aParts[i])
		bNumber, bErr := strconv.Atoi(bParts[i])
		if aErr != nil || bErr != nil {
			if order := strings.Compare(aParts[i], bParts[i]); order != 0 {
				return order
			}
			continue
		}
		if aNumber != bNumber {
			return aNumber - bNumber
		}
	}
	return len(aParts) - len(bParts)
}

// Resolve applies rule 6 to an instance's status: a release read from the
// instance stays known; otherwise the instance is assumed to run the latest
// release of its product that has a catalog; otherwise it stays unknown.
func (s *Store) Resolve(status instance.Status) instance.Status {
	if status.ReleaseBasis == instance.Known && status.Release.Version != "" {
		return status
	}
	releases := s.Releases(status.Product)
	if len(releases) == 0 {
		status.Release = instance.Release{}
		status.ReleaseBasis = instance.Unknown
		return status
	}
	status.Release = releases[len(releases)-1]
	status.ReleaseBasis = instance.Assumed
	return status
}

// Catalog returns the release's catalog, or ErrNoCatalog.
func (s *Store) Catalog(release instance.Release) (*Catalog, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if cached, found := s.catalogs[release]; found {
		return cached, nil
	}
	var catalog Catalog
	if err := s.read(release, catalogFile, &catalog); err != nil {
		return nil, err
	}
	if catalog.Release != release {
		return nil, fmt.Errorf("%s: the catalog is for %s", release, catalog.Release)
	}
	s.catalogs[release] = &catalog
	return &catalog, nil
}

// Service returns a service's model in the release, read from the release's
// own catalog only (rule 9).
func (s *Store) Service(release instance.Release, id model.ServiceID) (*model.Service, error) {
	if _, err := s.Catalog(release); err != nil {
		return nil, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	key := serviceKey{release: release, service: id}
	if cached, found := s.services[key]; found {
		return cached, nil
	}
	var service model.Service
	if err := s.read(release, string(id)+".json", &service); err != nil {
		if errors.Is(err, ErrNoCatalog) {
			return nil, fmt.Errorf("%s in %s: %w", id, release, ErrUnknownService)
		}
		return nil, err
	}
	if service.ID != id {
		return nil, fmt.Errorf("%s in %s: the model is for %s", id, release, service.ID)
	}
	s.services[key] = &service
	return &service, nil
}

// read decodes one file of a release's catalog folder.
func (s *Store) read(release instance.Release, name string, v any) error {
	source, found := s.sources[release.Product]
	if !found || release.Version == "" || !fs.ValidPath(release.Version) || strings.Contains(release.Version, "/") {
		return fmt.Errorf("%s: %w", release, ErrNoCatalog)
	}
	data, err := fs.ReadFile(source, path.Join(release.Version, name))
	if errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("%s: %w", release, ErrNoCatalog)
	}
	if err != nil {
		return fmt.Errorf("read %s of %s: %w", name, release, err)
	}
	if err := json.Unmarshal(data, v); err != nil {
		return fmt.Errorf("decode %s of %s: %w", name, release, err)
	}
	return nil
}
