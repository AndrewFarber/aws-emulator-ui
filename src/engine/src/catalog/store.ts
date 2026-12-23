// The catalogs, shipped and downloaded, read lazily: a release's catalog.json
// when first asked, each service's Smithy model when first described.

import { existsSync, readdirSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { promisify } from "node:util"
import { gunzip } from "node:zlib"

import { sdkServiceFor } from "../calls/sdk-service.ts"
import { EngineError } from "../errors.ts"
import type {
  ResourceTypeList,
  ServiceDescription,
  ServiceID,
  ServiceList,
  Shape,
  ShapeID,
} from "../protocol.ts"
import { type Catalog, catalogFile, modelFile } from "./catalog.ts"
import { type Category, otherCategory, serviceCategories } from "./categories.ts"
import { eventSourceOf, loadService, type ServiceModel, type SmithyDocument } from "./smithy.ts"

const gunzipBuffer = promisify(gunzip)

/** One service an event source names, with the operations its model has. */
export interface SourceService {
  service: ServiceID
  operations: ReadonlySet<string>
}

/** Each event source CloudTrail names, with the services whose models name it. */
export type EventSources = ReadonlyMap<string, SourceService[]>

export class CatalogStore {
  private readonly dirs: string[]
  private readonly categories: Record<ServiceID, Category>
  private readonly catalogs = new Map<string, Promise<Catalog>>()
  private readonly documents = new Map<string, Promise<SmithyDocument>>()
  private readonly services = new Map<string, Promise<ServiceModel>>()
  private readonly eventSources = new Map<string, Promise<EventSources>>()

  /**
   * dirs are the folders of catalogs, shipped first, then downloaded: each holds
   * one folder per release, with its catalog.json. When two hold a release, the
   * first wins. categories gives each service's category (a test passes its own).
   */
  constructor(
    dirs: string | string[],
    categories: Record<ServiceID, Category> = serviceCategories,
  ) {
    this.dirs = typeof dirs === "string" ? [dirs] : dirs
    this.categories = categories
  }

  /** The releases with a catalog, oldest first. */
  releases(): string[] {
    const names = new Set<string>()
    for (const dir of this.dirs) {
      for (const name of releaseFolders(dir)) {
        names.add(name)
      }
    }
    return [...names].sort(compareVersions)
  }

  /**
   * The release whose catalog an instance uses: its own release when that has
   * a catalog, otherwise the newest catalog, which the app shows as assumed
   * (ontology rule 4).
   */
  catalogFor(release: string | undefined): string {
    const releases = this.releases()
    if (release !== undefined && releases.includes(release)) {
      return release
    }
    const newest = releases.at(-1)
    if (newest === undefined) {
      throw new EngineError("unavailable", "AWS Emulator UI has no catalogs")
    }
    return newest
  }

  /** One release's catalog. */
  catalog(release: string): Promise<Catalog> {
    let catalog = this.catalogs.get(release)
    if (!catalog) {
      catalog = this.read<Catalog>(release, catalogFile).then((read) => {
        if (read.release !== release) {
          throw new Error(`the catalog in ${release}/ is for ${read.release}`)
        }
        return read
      })
      this.catalogs.set(release, catalog)
      catalog.catch(() => this.catalogs.delete(release))
    }
    return catalog
  }

  /**
   * One service's Smithy JSON, as the release ships it: its model merged with
   * its local additions. The engine calls the service from it.
   */
  async document(release: string, id: ServiceID): Promise<SmithyDocument> {
    const catalog = await this.catalog(release)
    if (!catalog.services.some((service) => service.service === id)) {
      throw new EngineError("notFound", `${release} has no service ${id}`)
    }
    const key = `${release}/${id}`
    let document = this.documents.get(key)
    if (!document) {
      document = this.read<SmithyDocument>(release, modelFile(id))
      this.documents.set(key, document)
      document.catch(() => this.documents.delete(key))
    }
    return document
  }

  /** One service's model, read from its Smithy JSON. */
  async service(release: string, id: ServiceID): Promise<ServiceModel> {
    const key = `${release}/${id}`
    let service = this.services.get(key)
    if (!service) {
      service = this.document(release, id).then(loadService)
      this.services.set(key, service)
      service.catch(() => this.services.delete(key))
    }
    return service
  }

  /** Every service in the release's catalog, from catalog.json alone. */
  async listServices(release: string): Promise<ServiceList> {
    const catalog = await this.catalog(release)
    const services = catalog.services.map((coverage) => ({
      service: coverage.service,
      name: coverage.name,
      docs: coverage.docs,
      category: this.categoryOf(coverage.service),
      operations: coverage.operations,
      notImplemented: coverage.notImplemented.length,
    }))
    return { catalog: release, services }
  }

  /**
   * A service's category (ontology rule 11): the one categories.ts gives it, or
   * Other when it names none, as for a downloaded catalog's service the shipped
   * release doesn't have.
   */
  private categoryOf(id: ServiceID): Category {
    return this.categories[id] ?? otherCategory
  }

  /** A service's operations, each with whether the release implements it. */
  async describeService(release: string, id: ServiceID): Promise<ServiceDescription> {
    const model = await this.service(release, id)
    const coverage = (await this.catalog(release)).services.find(
      (service) => service.service === id,
    )
    const notImplemented = new Set(coverage?.notImplemented)
    // The protocol the engine calls the service with, of those its model offers.
    const { protocolTrait } = sdkServiceFor(await this.document(release, id))
    return {
      catalog: release,
      service: model.id,
      name: model.name,
      protocol: protocolTrait.split("#")[1],
      apiVersion: model.apiVersion,
      docs: model.docs,
      operations: model.operations.map((operation) => ({
        ...operation,
        implemented: !notImplemented.has(operation.name),
      })),
      resources: model.resources,
    }
  }

  /** The shapes asked for, and every shape they reach. */
  async shapes(release: string, id: ServiceID, ids: ShapeID[]): Promise<Shape[]> {
    const model = await this.service(release, id)
    const found = new Map<ShapeID, Shape>()
    const visit = (shapeId: ShapeID) => {
      if (found.has(shapeId)) {
        return
      }
      const shape = model.shapes.get(shapeId)
      if (!shape) {
        throw new EngineError("notFound", `${id} has no shape ${shapeId}`)
      }
      found.set(shapeId, shape)
      const reached = [shape.element, shape.key, ...(shape.members ?? []).map((m) => m.shape)]
      for (const next of reached) {
        if (next !== undefined) {
          visit(next)
        }
      }
    }
    for (const shapeId of ids) {
      visit(shapeId)
    }
    return [...found.values()]
  }

  /**
   * Each event source the release's models name, with the services naming it:
   * usually one, but some share one (EventBridge and CloudWatch Events both
   * name events.amazonaws.com). Read from every model once per release; the
   * models aren't kept, only what this needs of them.
   */
  sourcesOf(release: string): Promise<EventSources> {
    let sources = this.eventSources.get(release)
    if (!sources) {
      sources = this.readEventSources(release)
      this.eventSources.set(release, sources)
      sources.catch(() => this.eventSources.delete(release))
    }
    return sources
  }

  private async readEventSources(release: string): Promise<EventSources> {
    const catalog = await this.catalog(release)
    const sources = new Map<string, SourceService[]>()
    for (const coverage of catalog.services) {
      const document = await this.read<SmithyDocument>(release, modelFile(coverage.service))
      const { source, operations } = eventSourceOf(document)
      if (source === undefined) {
        continue
      }
      const named = sources.get(source) ?? []
      named.push({ service: coverage.service, operations: new Set(operations) })
      sources.set(source, named)
    }
    return sources
  }

  async resourceTypes(release: string): Promise<ResourceTypeList> {
    const catalog = await this.catalog(release)
    return { catalog: release, resourceTypes: catalog.resourceTypes }
  }

  /** The first folder of catalogs that holds the release; the first folder when none does. */
  private dirOf(release: string): string {
    const found = this.dirs.find((dir) => existsSync(join(dir, release)))
    return found ?? this.dirs[0]
  }

  /** A JSON file in the release's folder; gunzipped first when its name ends in .gz. */
  private async read<T>(release: string, file: string): Promise<T> {
    let bytes: Buffer
    try {
      bytes = await readFile(join(this.dirOf(release), release, file))
    } catch {
      throw new EngineError("unavailable", `no catalog file ${file} for release ${release}`)
    }
    if (file.endsWith(".gz")) {
      bytes = await gunzipBuffer(bytes)
    }
    return JSON.parse(bytes.toString("utf8")) as T
  }
}

/** The release folders in one folder of catalogs; none when it doesn't exist. */
function releaseFolders(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    return []
  }
}

/** Orders versions by their numbers: 1.0.999 before 1.0.1046. */
export function compareVersions(a: string, b: string): number {
  const aParts = a.split(".")
  const bParts = b.split(".")
  for (let i = 0; i < Math.min(aParts.length, bParts.length); i++) {
    const aNumber = Number(aParts[i])
    const bNumber = Number(bParts[i])
    if (Number.isNaN(aNumber) || Number.isNaN(bNumber)) {
      const order = aParts[i].localeCompare(bParts[i])
      if (order !== 0) {
        return order
      }
    } else if (aNumber !== bNumber) {
      return aNumber - bNumber
    }
  }
  return aParts.length - bParts.length
}
