// A catalog: what AWS Emulator UI knows about one release, extracted from its source
// by `just catalog`. A release's folder holds catalog.json and each service's
// Smithy model as <service>.json.gz (gzip-compressed JSON).

import type { ResourceTypeCoverage, ServiceID } from "../protocol.ts"

/** The file in a release's folder that holds its catalog. */
export const catalogFile = "catalog.json"

/** The file in a release's folder that holds a service's Smithy model. */
export function modelFile(service: ServiceID): string {
  return `${service}.json.gz`
}

/** One release's coverage. */
export interface Catalog {
  /** The release: "1.0.1296". */
  release: string
  /** The commit of the release's source it was extracted from. */
  source: string
  services: ServiceCoverage[]
  /** Every resource type the release's CloudFormation recognises, by name. */
  resourceTypes: ResourceTypeCoverage[]
}

/** One service's coverage: which of its operations the release doesn't implement. */
export interface ServiceCoverage {
  service: ServiceID
  name: string
  /** The first paragraph of its model's documentation, as plain text; none if it has none. */
  docs?: string
  /** How many operations its model has, so listing services reads no model. */
  operations: number
  /** Operations whose handler is a scaffolded stub, or that aren't wired. */
  notImplemented: string[]
}
