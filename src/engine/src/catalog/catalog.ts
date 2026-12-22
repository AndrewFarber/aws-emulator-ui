// A catalog: what AWS Emulator UI knows about one release, extracted from its source
// by `just catalog`. A release's folder holds catalog.json and each service's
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
 * The format of the catalogs this engine reads, and its extractor writes. A
 * published catalog carries it in its manifest and its GitHub release's tag, so
 * an app downloads only catalogs in its own format. Bump it when the
 * extractor's output changes (catalog.json's fields, the models, or a fix to
 * coverage): the publish-catalog workflow then publishes every release again,
 * under the new tags, and apps of the old format keep downloading the old ones.
 */
export const catalogFormat = 1

/** The GitHub release a release's catalog is published as: catalog-1.0.1325-format-1. */
export function catalogTag(release: string): string {
  return `catalog-${release}-format-${catalogFormat}`
}

/**
 * The folder of downloaded catalogs in the app's data folder: one per format,
 * so a catalog downloaded by an app of another format is never read.
 */
export function downloadedCatalogs(appData: string): string {
  return join(appData, "catalogs", `format-${catalogFormat}`)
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
