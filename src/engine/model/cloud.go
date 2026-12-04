// Package model describes what a release accepts: its cloud, services,
// operations and schemas. It is cloud-neutral; a cloud's own model format
// is parsed elsewhere (ontology rule 13).
//
// Phase 1 needs only Cloud. Services, operations and schemas arrive in
// Phase 2 with the catalog.
package model

// Cloud is whose API a product speaks, such as "aws". The closed set of
// clouds is in docs/ontology.md; each cloud's package defines its own value.
type Cloud string
