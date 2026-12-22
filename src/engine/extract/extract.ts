// Builds a release's catalog from its own source: every service it ships
// (each services/service-com-amazonaws-* folder with a smithy-model/), with
// its Smithy model (and the model's local additions) and which operations its
// handlers leave unimplemented; and which resource types its CloudFormation
// creates.
//
// An operation is not implemented when its handler is a scaffolded stub (its
// header comment says SCAFFOLDED, NOT IMPLEMENTED; it answers 501) or it has
// no handler at all (SKIPPED_STUBS.md lists the ones left unwired). Every
// other operation is implemented: the release has code for it, which says
// nothing about whether that code is correct.

import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, extname, join } from "node:path"

import type { Catalog, ServiceCoverage } from "../src/catalog/catalog.ts"
import { loadService, mergeDocuments, type SmithyDocument } from "../src/catalog/smithy.ts"
import type { ServiceID } from "../src/protocol.ts"
import { cloudFormationState, readResourceTypes } from "./resource-types.ts"

const servicesDir = "services"
/** The start of every service folder's name: service-com-amazonaws-s3-amazons3. */
const serviceFolderPrefix = "service-com-amazonaws-"
const modelDir = "smithy-model"
const operationsDir = "src/ops"
const stubMarker = "SCAFFOLDED, NOT IMPLEMENTED"
const operationTag = "//! @op "

export interface ExtractInput {
  /** The release: "1.0.1296". */
  release: string
  /** A checkout of the release's tag: what sourcePaths names. */
  source: string
  /** The commit the tag points at. */
  commit: string
}

/** A release's catalog, and each service's merged Smithy model. */
export interface ExtractResult {
  catalog: Catalog
  models: Map<ServiceID, SmithyDocument>
}

/**
 * Extracts every service the release ships. Throws when any service folder
 * fails (its model doesn't load, a handler names an operation the model
 * lacks, or two folders' models have one service ID), naming every failure:
 * a service must never drop out of the catalog unnoticed.
 */
export function extract(input: ExtractInput): ExtractResult {
  const services: ServiceCoverage[] = []
  const models = new Map<ServiceID, SmithyDocument>()
  const folderOf = new Map<ServiceID, string>()
  const failures: string[] = []
  for (const folder of serviceFolders(input.source)) {
    try {
      const [coverage, document] = extractService(join(input.source, servicesDir, folder))
      const other = folderOf.get(coverage.service)
      if (other !== undefined) {
        throw new Error(`its service ID ${coverage.service} is also ${other}'s`)
      }
      folderOf.set(coverage.service, folder)
      services.push(coverage)
      models.set(coverage.service, document)
    } catch (error) {
      failures.push(`${folder}: ${(error as Error).message}`)
    }
  }
  if (failures.length > 0) {
    throw new Error(`${failures.length} service folders failed:\n${failures.join("\n")}`)
  }
  services.sort((a, b) => a.service.localeCompare(b.service))
  return {
    catalog: {
      release: input.release,
      source: input.commit,
      services,
      resourceTypes: readResourceTypes(input.source),
    },
    models,
  }
}

/**
 * The release's service folders, sorted: each folder under services/ named
 * service-com-amazonaws-* that has a smithy-model/. Other folders there
 * (common, smithy-model-embed, …) are shared code, not services.
 */
export function serviceFolders(source: string): string[] {
  const dir = join(source, servicesDir)
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(serviceFolderPrefix))
    .filter((entry) => existsSync(join(dir, entry.name, modelDir)))
    .map((entry) => entry.name)
    .sort()
}

/** One service folder's coverage and merged model. Its ID comes from its model alone. */
function extractService(folder: string): [ServiceCoverage, SmithyDocument] {
  const document = readModel(folder)
  const model = loadService(document)
  const operations = model.operations.map((operation) => operation.name)
  const coverage: ServiceCoverage = {
    service: model.id,
    name: model.name,
    docs: firstParagraph(model.docs),
    operations: operations.length,
    notImplemented: notImplemented(join(folder, operationsDir), operations),
  }
  return [coverage, document]
}

/**
 * A service folder's Smithy model merged with its local additions. The model
 * is AWS's snapshot, named after the folder (service-com-amazonaws-s3-amazons3
 * keeps com-amazonaws-s3-amazons3.json); every other JSON file beside it is a
 * local addition (local-additions.json, and a few named for what they add),
 * merged after it in name order. The release's own model, nothing else
 * (ontology rule 2).
 */
function readModel(folder: string): SmithyDocument {
  const dir = join(folder, modelDir)
  const snapshot = `${basename(folder).slice("service-".length)}.json`
  if (!existsSync(join(dir, snapshot))) {
    throw new Error(`no model ${snapshot} in ${dir}`)
  }
  const additions = readdirSync(dir)
    .filter((name) => extname(name) === ".json" && name !== snapshot)
    .sort()
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8")) as SmithyDocument
  return mergeDocuments([snapshot, ...additions].map(read))
}

/**
 * The service's operations the release doesn't implement, in the model's
 * order. Throws for a handler of an operation the model lacks: the folder
 * would be the wrong one.
 */
function notImplemented(opsDir: string, operations: string[]): string[] {
  const handlers = readHandlers(opsDir)
  const extra = [...handlers.keys()].filter((name) => !operations.includes(name)).sort()
  if (extra.length > 0) {
    throw new Error(`handlers for operations the model doesn't have: ${extra.join(", ")}`)
  }
  return operations.filter((name) => handlers.get(name) !== "implemented")
}

/**
 * Each operation's handler, from its header comment:
 *
 *   //! @op GetBucketCors
 *   //! Returns the CORS configuration ...
 *
 * A stub's comment says SCAFFOLDED, NOT IMPLEMENTED.
 */
function readHandlers(dir: string): Map<string, "implemented" | "stub"> {
  const handlers = new Map<string, "implemented" | "stub">()
  if (!existsSync(dir)) {
    return handlers
  }
  for (const name of readdirSync(dir).filter((file) => extname(file) === ".rs")) {
    const file = join(dir, name)
    const [operation, comment] = readHeader(readFileSync(file, "utf8"))
    if (!operation) {
      continue
    }
    if (handlers.has(operation)) {
      throw new Error(`${file}: a second handler for ${operation}`)
    }
    handlers.set(operation, comment.includes(stubMarker) ? "stub" : "implemented")
  }
  return handlers
}

/** The operation a handler file's header names, and its header comment's first paragraph. */
function readHeader(source: string): [string | undefined, string] {
  let operation: string | undefined
  const notes: string[] = []
  for (const raw of source.split("\n")) {
    const line = raw.trim()
    if (operation === undefined) {
      if (line.startsWith(operationTag)) {
        operation = line.slice(operationTag.length).trim()
      }
      continue
    }
    const isDoc = line.startsWith("//!")
    const text = line.slice(3).trim()
    if (isDoc && text === "" && notes.length === 0) {
      continue
    }
    if (!isDoc || text === "") {
      break
    }
    notes.push(text)
  }
  return [operation, notes.join(" ")]
}

/**
 * The paths of a release's source the extractor reads, as sparse-checkout
 * patterns: every service folder's Smithy model files and top-level handlers
 * (not their tests, shared types or helper modules), and all of
 * CloudFormation's state, since provisioner_for's type constants are defined
 * throughout it. A * matches within one path segment only.
 */
export function sourcePaths(): string[] {
  const folders = `/${servicesDir}/${serviceFolderPrefix}*`
  return [
    `${folders}/${modelDir}/*.json`,
    `${folders}/${operationsDir}/*.rs`,
    `/${cloudFormationState}/`,
  ]
}

/** A plain-text documentation's first paragraph, the catalog's short description. */
function firstParagraph(docs: string | undefined): string | undefined {
  return docs?.split("\n\n")[0]
}
