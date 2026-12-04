// Package catalog knows what each release covers. A catalog holds one
// release's own models and, for each operation, its coverage: a level plus
// the evidence for it. Catalogs are extracted from each release's source,
// committed as JSON and embedded in the binary; observations, the 501s seen
// at runtime, only lower their levels (ontology rules 5 to 9).
package catalog

import (
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Level is how well a release supports an operation: the closed set in
// docs/ontology.md.
type Level string

// The levels, from least to most known support. Unknown means there is no
// catalog to say.
const (
	Unknown  Level = "unknown"
	None     Level = "none"
	Works    Level = "works"
	Partial  Level = "partial"
	Verified Level = "verified"
)

// Levels lists every level, in the order counts and legends show them.
var Levels = []Level{Verified, Works, Partial, None, Unknown}

// Catalog is everything known about one release.
type Catalog struct {
	Release instance.Release `json:"release"`
	// Source is the commit of the product's source the catalog was
	// extracted from.
	Source string `json:"source"`
	// Fidelity names the fidelity test suite release that Tests counts come
	// from, when there is one.
	Fidelity string `json:"fidelity,omitempty"`
	// Services are ordered by ID.
	Services []ServiceCoverage `json:"services"`
	// ResourceTypes are the resource types the release recognises, ordered by
	// name; empty when the catalog doesn't cover resource types.
	ResourceTypes []ResourceTypeCoverage `json:"resourceTypes,omitempty"`
}

// ServiceCoverage is one service's coverage in a release.
type ServiceCoverage struct {
	Service model.ServiceID `json:"service"`
	// Name is for people, such as "Amazon Simple Storage Service".
	Name string `json:"name"`
	// Operations are ordered by name: every operation the service's model
	// has, so their count is the number modeled.
	Operations []Coverage `json:"operations"`
}

// Coverage is how well one release supports one operation. It has no
// instance field: coverage belongs to a release (rule 5).
type Coverage struct {
	Operation string `json:"operation"`
	Level     Level  `json:"level"`
	// Notes are what the product's own source says about the operation.
	Notes string `json:"notes,omitempty"`
	// Tests is how many fidelity tests call the operation.
	Tests int `json:"tests"`
	// Issues are the product's known issues for the operation that are
	// still open in this release.
	Issues []Issue `json:"issues,omitempty"`
	// Refused are inputs an instance refused with 501, seen at runtime.
	Refused []RefusedInput `json:"refused,omitempty"`
}

// Issue is one of the product's own known-issue reports.
type Issue struct {
	// ID names the report, such as its file name.
	ID    string `json:"id"`
	Title string `json:"title"`
}

// RefusedInput is an input an instance answered 501 to: the operation works,
// but not with this header or parameter.
type RefusedInput struct {
	Location model.Location `json:"location"`
	// Name is the header or parameter, when the instance named it.
	Name string `json:"name,omitempty"`
}

// ResourceTypeCoverage is how well one release supports one resource type,
// such as "AWS::S3::Bucket" (rule 14). It has no instance field (rule 5).
type ResourceTypeCoverage struct {
	ResourceType string `json:"resourceType"`
	Level        Level  `json:"level"`
	// Notes say what the release does with the resource type.
	Notes string `json:"notes,omitempty"`
	// Issues are the product's known issues for it, still open in this release.
	Issues []Issue `json:"issues,omitempty"`
}
