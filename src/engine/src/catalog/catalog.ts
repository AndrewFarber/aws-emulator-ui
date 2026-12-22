// A catalog: what AWS Emulator UI knows about one release, extracted from its source
// by the publish-catalog workflow (scripts/catalog.sh). A release's folder holds catalog.json and each service's
// Smithy model as <service>.json.gz (gzip-compressed JSON).

import { join } from "node:path"

import type { ResourceTypeCoverage, ServiceID } from "../protocol.ts"

/** The file in a release's folder that holds its catalog. */
export const catalogFile = "catalog.json"

/** The file in a release's folder that holds a service's Smithy model. */
export function modelFile(service: ServiceID): string {
  return `${service}.json.gz`
}

/**
 * The GitHub release a release's catalog is published as: catalog-1.0.1325.
 * The publish-catalog workflow publishes each release's catalog once and never
 * again, so every app reads every published catalog: catalog.json and the
 * models may only gain optional fields, which an app that doesn't know them
 * ignores.
 */
export function catalogTag(release: string): string {
  return `catalog-${release}`
}

/** The folder of downloaded catalogs in the app's data folder, one per release. */
export function downloadedCatalogs(appData: string): string {
  return join(appData, "catalogs")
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
