package catalog

import (
	"encoding/json"
	"errors"
	"io/fs"
	"maps"
	"slices"
	"testing"
	"testing/fstest"

	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

const product instance.Product = "test-product"

var (
	older  = instance.Release{Product: product, Version: "1.0.987"}
	latest = instance.Release{Product: product, Version: "1.0.1046"}
)

// testStore holds catalogs for two releases. Only the older one models
// Extra, so a test can tell which release a model came from.
func testStore(t *testing.T) *Store {
	t.Helper()
	files := fstest.MapFS{}
	add := func(path string, v any) {
		data, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		files[path] = &fstest.MapFile{Data: data}
	}

	for _, release := range []instance.Release{older, latest} {
		operations := []Coverage{
			{Operation: "GetThing", Level: Works, Tests: 3},
			{Operation: "PutThing", Level: Partial, Issues: []Issue{{ID: "1.md", Title: "slow"}}},
			{Operation: "WatchThing", Level: None},
		}
		service := model.Service{
			ID:   "things",
			Name: "Things " + release.Version,
			Operations: []model.Operation{
				{Name: "GetThing", Input: "t#GetThingInput", Docs: "Gets a thing."},
				{Name: "PutThing", Input: "t#PutThingInput"},
				{Name: "WatchThing"},
			},
			Schemas: map[model.SchemaID]model.Schema{
				"t#GetThingInput": {ID: "t#GetThingInput", Type: model.Structure, Members: []model.Member{
					{Name: "Name", Schema: "t#Name"},
					{Name: "Parts", Schema: "t#Parts"},
				}},
				"t#PutThingInput": {ID: "t#PutThingInput", Type: model.Structure},
				"t#Parts":         {ID: "t#Parts", Type: model.List, Element: "t#GetThingInput"},
				"t#Name":          {ID: "t#Name", Type: model.String},
			},
		}
		if release == older {
			service.Schemas["t#Extra"] = model.Schema{ID: "t#Extra", Type: model.String}
		}
		add(release.Version+"/catalog.json", Catalog{
			Release:  release,
			Services: []ServiceCoverage{{Service: "things", Name: service.Name, Operations: operations}},
		})
		add(release.Version+"/things.json", service)
	}
	files["README.md"] = &fstest.MapFile{Data: []byte("not a release")}
	return NewStore(map[instance.Product]fs.FS{product: files})
}

func TestReleasesAreOrderedByVersionNumbers(t *testing.T) {
	got := testStore(t).Releases(product)

	if want := []instance.Release{older, latest}; !slices.Equal(got, want) {
		t.Errorf("Releases = %v, want %v (1.0.1046 after 1.0.987)", got, want)
	}
	if got := testStore(t).Releases("other"); got != nil {
		t.Errorf("Releases of a product with no catalogs = %v", got)
	}
}

func TestResolveKeepsAKnownRelease(t *testing.T) {
	status := instance.Status{Product: product, Release: older, ReleaseBasis: instance.Known}

	got := testStore(t).Resolve(status)

	if got.Release != older || got.ReleaseBasis != instance.Known {
		t.Errorf("Resolve = %v %s, want the known release kept", got.Release, got.ReleaseBasis)
	}
}

func TestResolveAssumesTheLatestRelease(t *testing.T) {
	status := instance.Status{Product: product, ReleaseBasis: instance.Unknown}

	got := testStore(t).Resolve(status)

	if got.Release != latest || got.ReleaseBasis != instance.Assumed {
		t.Errorf("Resolve = %v %s, want %v assumed (rule 6)", got.Release, got.ReleaseBasis, latest)
	}
}

func TestResolveWithoutCatalogsIsUnknown(t *testing.T) {
	status := instance.Status{Product: "other", ReleaseBasis: instance.Unknown}

	got := testStore(t).Resolve(status)

	if got.Release != (instance.Release{}) || got.ReleaseBasis != instance.Unknown {
		t.Errorf("Resolve = %v %s, want unknown", got.Release, got.ReleaseBasis)
	}
}

func TestServiceComesFromTheReleaseItself(t *testing.T) {
	store := testStore(t)

	fromLatest, err := store.Service(latest, "things")
	if err != nil {
		t.Fatal(err)
	}
	fromOlder, err := store.Service(older, "things")
	if err != nil {
		t.Fatal(err)
	}

	if _, found := fromLatest.Schemas["t#Extra"]; found {
		t.Error("the latest release's model has a schema only the older release has (rule 9)")
	}
	if _, found := fromOlder.Schemas["t#Extra"]; !found {
		t.Error("the older release's model lost its own schema")
	}
}

func TestStoreErrors(t *testing.T) {
	store := testStore(t)
	unknown := instance.Release{Product: product, Version: "2.0.0"}

	if _, err := store.Catalog(unknown); !errors.Is(err, ErrNoCatalog) {
		t.Errorf("Catalog of a release without one: %v, want ErrNoCatalog", err)
	}
	if _, err := store.Catalog(instance.Release{Product: product, Version: "../x"}); !errors.Is(err, ErrNoCatalog) {
		t.Errorf("Catalog of a path: %v, want ErrNoCatalog", err)
	}
	if _, err := store.Service(latest, "nothing"); !errors.Is(err, ErrUnknownService) {
		t.Errorf("Service that isn't there: %v, want ErrUnknownService", err)
	}
	if _, err := store.Schemas(latest, "things", []model.SchemaID{"t#Nothing"}); !errors.Is(err, ErrUnknownSchema) {
		t.Errorf("Schemas that aren't there: %v, want ErrUnknownSchema", err)
	}
}

func TestListServicesCountsLevels(t *testing.T) {
	status := instance.Status{Product: product, Release: latest, ReleaseBasis: instance.Assumed}

	got := testStore(t).ListServices(status, nil)

	if got.Release != latest || got.ReleaseBasis != instance.Assumed || len(got.Services) != 1 {
		t.Fatalf("ListServices = %+v", got)
	}
	summary := got.Services[0]
	want := map[Level]int{Verified: 0, Works: 1, Partial: 1, None: 1, Unknown: 0}
	if summary.Operations != 3 || !maps.Equal(summary.Counts, want) {
		t.Errorf("summary = %+v, want 3 operations counted %v", summary, want)
	}
}

func TestListServicesWithoutACatalogIsEmpty(t *testing.T) {
	status := instance.Status{Product: "other", ReleaseBasis: instance.Unknown}

	got := testStore(t).ListServices(status, nil)

	if got.Services == nil || len(got.Services) != 0 {
		t.Errorf("Services = %#v, want an empty list", got.Services)
	}
}

func TestObservationsOnlyLowerLevels(t *testing.T) {
	status := instance.Status{Product: product, Release: latest, ReleaseBasis: instance.Known}
	observations := []Observation{
		{Service: "things", Operation: "GetThing"},
		{Service: "things", Operation: "PutThing", Refused: &RefusedInput{Location: model.Header}},
		{Service: "things", Operation: "WatchThing", Refused: &RefusedInput{Location: model.Query}},
		{Service: "other", Operation: "GetThing"},
	}

	got, err := testStore(t).DescribeService(status, "things", observations)
	if err != nil {
		t.Fatal(err)
	}

	levels := map[string]Level{}
	for _, operation := range got.Operations {
		levels[operation.Name] = operation.Coverage.Level
	}
	want := map[string]Level{
		"GetThing":   None,    // a 501 for the operation lowers works to none
		"PutThing":   Partial, // a refused input lowers to partial at most
		"WatchThing": None,    // never raised
	}
	if !maps.Equal(levels, want) {
		t.Errorf("levels = %v, want %v (rule 8)", levels, want)
	}
	if refused := got.Operations[1].Coverage.Refused; len(refused) != 1 || refused[0].Location != model.Header {
		t.Errorf("PutThing refused = %+v, want the header", refused)
	}
}

func TestApplyFromUnknown(t *testing.T) {
	got := Apply(Coverage{Level: Unknown}, Observation{Refused: &RefusedInput{Location: model.Header}})
	if got.Level != Partial {
		t.Errorf("level = %q, want partial: an observation is news when nothing was known", got.Level)
	}
	again := Apply(got, Observation{Refused: &RefusedInput{Location: model.Header}})
	if len(again.Refused) != 1 {
		t.Errorf("refused = %+v, want the same input once", again.Refused)
	}
}

func TestDescribeServiceJoinsModelAndCoverage(t *testing.T) {
	status := instance.Status{Product: product, Release: latest, ReleaseBasis: instance.Known}

	got, err := testStore(t).DescribeService(status, "things", nil)
	if err != nil {
		t.Fatal(err)
	}

	if got.Name != "Things 1.0.1046" || len(got.Operations) != 3 {
		t.Fatalf("description = %+v", got)
	}
	first := got.Operations[0]
	if first.Name != "GetThing" || first.Docs != "Gets a thing." || first.Input != "t#GetThingInput" || first.Coverage.Tests != 3 {
		t.Errorf("GetThing = %+v", first)
	}
	if _, err := testStore(t).DescribeService(status, "nothing", nil); !errors.Is(err, ErrUnknownService) {
		t.Errorf("unknown service: %v", err)
	}
}

func TestSchemasIncludesEverySchemaReached(t *testing.T) {
	got, err := testStore(t).Schemas(latest, "things", []model.SchemaID{"t#GetThingInput"})
	if err != nil {
		t.Fatal(err)
	}

	var ids []model.SchemaID
	for _, schema := range got {
		ids = append(ids, schema.ID)
	}
	want := []model.SchemaID{"t#GetThingInput", "t#Name", "t#Parts"}
	if !slices.Equal(ids, want) {
		t.Errorf("schemas = %v, want %v: the named one first, each once, recursion included", ids, want)
	}
}
