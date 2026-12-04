package catalog

import (
	"slices"
	"strings"

	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

// notRecognised is the note for a resource type the release's catalog
// doesn't list: its deployment service refuses a template declaring it.
const notRecognised = "The release doesn't recognise it: a template declaring it is refused."

// ResourceType returns the release's coverage of a resource type. Without a
// catalog, or with one that doesn't cover resource types, the level is
// unknown; a type the catalog doesn't list is one the release doesn't
// recognise, so its level is none (rule 14).
func (s *Store) ResourceType(release instance.Release, resourceType string) ResourceTypeCoverage {
	unknown := ResourceTypeCoverage{ResourceType: resourceType, Level: Unknown}
	catalog, err := s.Catalog(release)
	if err != nil || len(catalog.ResourceTypes) == 0 {
		return unknown
	}
	index, found := slices.BinarySearchFunc(catalog.ResourceTypes, resourceType, func(c ResourceTypeCoverage, name string) int {
		return strings.Compare(c.ResourceType, name)
	})
	if !found {
		return ResourceTypeCoverage{ResourceType: resourceType, Level: None, Notes: notRecognised}
	}
	return catalog.ResourceTypes[index]
}
