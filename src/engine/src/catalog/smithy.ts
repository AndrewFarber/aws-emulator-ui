// Reads a service's Smithy JSON model (AWS's own) into its operations and
// shapes. Every shape comes from the model itself, or Smithy's prelude: a
// reference to anything else is refused (ontology rule 2).

import type {
  Constraints,
  Member,
  MemberLocation,
  ModelResource,
  OperationDescription,
  Pagination,
  ServiceID,
  Shape,
  ShapeID,
  ShapeType,
} from "../protocol.ts"
import { plainText } from "./docs.ts"

/** A Smithy JSON AST document: https://smithy.io/2.0/spec/json-ast.html */
export interface SmithyDocument {
  smithy: string
  shapes: Record<string, SmithyShape>
}

interface Reference {
  target: string
}

interface MemberReference extends Reference {
  traits?: Traits
}

type Traits = Record<string, unknown>

export interface SmithyShape {
  type: string
  version?: string
  traits?: Traits
  members?: Record<string, MemberReference>
  member?: MemberReference
  key?: MemberReference
  value?: MemberReference
  input?: Reference
  output?: Reference
  errors?: Reference[]
  operations?: Reference[]
  resources?: Reference[]
  collectionOperations?: Reference[]
  create?: Reference
  put?: Reference
  read?: Reference
  update?: Reference
  delete?: Reference
  list?: Reference
  identifiers?: Record<string, Reference>
}

/** An operation as the model describes it, before coverage. */
export type OperationModel = Omit<OperationDescription, "implemented">

/** A service's model: its operations, and every shape they reach. */
export interface ServiceModel {
  id: ServiceID
  name: string
  apiVersion: string
  docs?: string
  operations: OperationModel[]
  resources: ModelResource[]
  shapes: Map<ShapeID, Shape>
}

const trait = {
  documentation: "smithy.api#documentation",
  required: "smithy.api#required",
  httpHeader: "smithy.api#httpHeader",
  httpPrefixHeaders: "smithy.api#httpPrefixHeaders",
  httpQuery: "smithy.api#httpQuery",
  httpQueryParams: "smithy.api#httpQueryParams",
  httpLabel: "smithy.api#httpLabel",
  httpPayload: "smithy.api#httpPayload",
  enum: "smithy.api#enum",
  enumValue: "smithy.api#enumValue",
  length: "smithy.api#length",
  range: "smithy.api#range",
  pattern: "smithy.api#pattern",
  streaming: "smithy.api#streaming",
  paginated: "smithy.api#paginated",
  readonly: "smithy.api#readonly",
  title: "smithy.api#title",
  awsService: "aws.api#service",
  sigv4: "aws.auth#sigv4",
} as const

const preludeNamespace = "smithy.api#"
const unitShape = "smithy.api#Unit"

/** Smithy's simple types, by the shape type each becomes. */
const simpleTypes: Record<string, ShapeType> = {
  blob: "blob",
  boolean: "boolean",
  byte: "integer",
  short: "integer",
  integer: "integer",
  long: "long",
  bigInteger: "long",
  float: "double",
  double: "double",
  bigDecimal: "double",
  timestamp: "timestamp",
  document: "document",
  string: "string",
}

/**
 * Merges a service's model and its local additions into one document. An
 * addition replaces the model's shape, except an empty structure, which is
 * only a stub for one the model already has.
 */
export function mergeDocuments(documents: SmithyDocument[]): SmithyDocument {
  const shapes: Record<string, SmithyShape> = {}
  for (const [index, document] of documents.entries()) {
    if (!document.smithy?.startsWith("2.")) {
      throw new Error(`document ${index}: Smithy ${JSON.stringify(document.smithy)}, want 2.x`)
    }
    for (const [id, shape] of Object.entries(document.shapes ?? {})) {
      const existing = shapes[id]
      const isStub = shape.type === "structure" && Object.keys(shape.members ?? {}).length === 0
      if (existing?.type === "structure" && isStub) {
        continue
      }
      shapes[id] = shape
    }
  }
  return { smithy: "2.0", shapes }
}

/** What CloudTrail's events call a service, and the operations its events can name. */
export interface EventSource {
  /**
   * The service's cloudTrailEventSource: "states.amazonaws.com". When its model
   * names none, its SigV4 signing name's host: "scheduler.amazonaws.com". None
   * when the model names neither.
   */
  source?: string
  /** Every operation's name: "CreateStateMachine". */
  operations: string[]
}

/**
 * The service's event source, from its aws.api#service trait or else its
 * aws.auth#sigv4 trait, and its operations' names.
 */
export function eventSourceOf(document: SmithyDocument): EventSource {
  const shapes = Object.entries(document.shapes ?? {})
  const traits = shapes.find(([, shape]) => shape.type === "service")?.[1].traits ?? {}
  const awsService = traits[trait.awsService] as { cloudTrailEventSource?: string } | undefined
  const sigv4 = traits[trait.sigv4] as { name?: string } | undefined
  const signingHost = sigv4?.name ? `${sigv4.name}.amazonaws.com` : undefined
  const operations = shapes.filter(([, shape]) => shape.type === "operation")
  return {
    source: awsService?.cloudTrailEventSource || signingHost,
    operations: operations.map(([id]) => shapeName(id)),
  }
}

/** Reads a merged Smithy document into its service's model. */
export function loadService(document: SmithyDocument): ServiceModel {
  return new Loader(mergeDocuments([document]).shapes).service()
}

class Loader {
  private readonly shapes: Record<string, SmithyShape>
  private readonly loaded = new Map<ShapeID, Shape>()

  constructor(shapes: Record<string, SmithyShape>) {
    this.shapes = shapes
  }

  service(): ServiceModel {
    const ids = Object.keys(this.shapes).filter((id) => this.shapes[id].type === "service")
    if (ids.length !== 1) {
      throw new Error(`want exactly one service shape, found ${ids.length}`)
    }
    const shape = this.shapes[ids[0]]
    const traits = shape.traits ?? {}
    const sdkId =
      (traits[trait.awsService] as { sdkId?: string } | undefined)?.sdkId || shapeName(ids[0])
    const defaults = (traits[trait.paginated] as Pagination | undefined) ?? {}

    const operations = this.operationIds(ids[0]).map((id) => {
      try {
        return this.operation(id, defaults)
      } catch (error) {
        throw new Error(`operation ${id}: ${(error as Error).message}`)
      }
    })
    operations.sort((a, b) => a.name.localeCompare(b.name))
    return {
      id: sdkId.replaceAll(" ", "").toLowerCase(),
      name: text(traits[trait.title]) || sdkId,
      apiVersion: shape.version ?? "",
      docs: plainText(text(traits[trait.documentation])) || undefined,
      operations,
      resources: this.resources(ids[0]),
      shapes: this.loaded,
    }
  }

  /** The service's operations: its own, and every model resource's, recursively. */
  private operationIds(serviceId: string): string[] {
    const ids: string[] = []
    const visit = (id: string) => {
      const shape = this.shapes[id]
      if (!shape) {
        throw new Error(`shape ${id}: not in the model`)
      }
      const lifecycle = [
        shape.create,
        shape.put,
        shape.read,
        shape.update,
        shape.delete,
        shape.list,
      ]
      const bound = [
        ...(shape.operations ?? []),
        ...(shape.collectionOperations ?? []),
        ...lifecycle.filter((ref) => ref !== undefined),
      ]
      for (const operation of bound) {
        if (!ids.includes(operation.target)) {
          ids.push(operation.target)
        }
      }
      for (const resource of shape.resources ?? []) {
        visit(resource.target)
      }
    }
    visit(serviceId)
    return ids
  }

  /** The model resources the service binds, directly or through other resources, by name. */
  private resources(serviceId: string): ModelResource[] {
    const found: ModelResource[] = []
    const visit = (id: string) => {
      for (const reference of this.shapes[id]?.resources ?? []) {
        const shape = this.shapes[reference.target]
        if (
          shape?.type !== "resource" ||
          found.some((r) => r.name === shapeName(reference.target))
        ) {
          continue
        }
        const resource: ModelResource = {
          name: shapeName(reference.target),
          identifiers: Object.fromEntries(
            Object.entries(shape.identifiers ?? {}).map(([name, target]) => [name, target.target]),
          ),
          operations: [...(shape.operations ?? []), ...(shape.collectionOperations ?? [])].map(
            (op) => shapeName(op.target),
          ),
        }
        for (const step of ["create", "put", "read", "update", "delete", "list"] as const) {
          const target = shape[step]?.target
          if (target) {
            resource[step] = shapeName(target)
          }
        }
        found.push(resource)
        visit(reference.target)
      }
    }
    visit(serviceId)
    return found.sort((a, b) => a.name.localeCompare(b.name))
  }

  private operation(id: string, defaults: Pagination): OperationModel {
    const shape = this.shapes[id]
    if (shape?.type !== "operation") {
      throw new Error("not an operation shape")
    }
    const traits = shape.traits ?? {}
    const operation: OperationModel = { name: shapeName(id) }
    const docs = plainText(text(traits[trait.documentation]))
    if (docs) {
      operation.docs = docs
    }
    if (shape.input && shape.input.target !== unitShape) {
      operation.input = this.shape(shape.input.target)
    }
    if (shape.output && shape.output.target !== unitShape) {
      operation.output = this.shape(shape.output.target)
    }
    if (shape.errors?.length) {
      operation.errors = shape.errors.map((error) => this.shape(error.target))
    }
    const paginated = traits[trait.paginated] as Pagination | undefined
    if (paginated) {
      operation.pagination = { ...defaults, ...withoutEmpty(paginated) }
    }
    if (trait.readonly in traits) {
      operation.readonly = true
    }
    return operation
  }

  /** Loads a shape and every shape it reaches; returns its ID. */
  private shape(id: ShapeID): ShapeID {
    if (this.loaded.has(id)) {
      return id
    }
    const source = this.shapes[id]
    if (!source) {
      const prelude = preludeShape(id)
      if (!prelude) {
        throw new Error(`shape ${id}: not in the model`)
      }
      this.loaded.set(id, prelude)
      return id
    }
    const traits = source.traits ?? {}
    const shape: Shape = { id, type: "structure" }
    // Set before reaching members, so a recursive shape stops here.
    this.loaded.set(id, shape)
    const docs = plainText(text(traits[trait.documentation]))
    if (docs) {
      shape.docs = docs
    }
    if (trait.streaming in traits) {
      shape.streaming = true
    }
    try {
      this.fill(shape, source)
    } catch (error) {
      throw new Error(`shape ${id}: ${(error as Error).message}`)
    }
    const shapeConstraints = constraints(traits)
    if (shapeConstraints) {
      shape.constraints = shapeConstraints
    }
    return id
  }

  /** Sets a shape's type and what it holds, from its Smithy shape. */
  private fill(shape: Shape, source: SmithyShape): void {
    switch (source.type) {
      case "structure":
      case "union":
        shape.type = source.type
        shape.members = this.members(source.members ?? {})
        return
      case "list":
      case "set":
        shape.type = "list"
        shape.element = this.target(source.member)
        return
      case "map":
        shape.type = "map"
        shape.key = this.target(source.key)
        shape.element = this.target(source.value)
        return
      case "enum":
      case "intEnum":
        shape.type = "enum"
        shape.enum = enumValues(source)
        return
      case "string": {
        const values = legacyEnum(source.traits ?? {})
        shape.type = values.length > 0 ? "enum" : "string"
        if (values.length > 0) {
          shape.enum = values
        }
        return
      }
    }
    const simple = simpleTypes[source.type]
    if (!simple) {
      throw new Error(`type ${JSON.stringify(source.type)} has no shape type`)
    }
    shape.type = simple
  }

  private target(reference: MemberReference | undefined): ShapeID {
    if (!reference) {
      throw new Error("missing member")
    }
    return this.shape(reference.target)
  }

  private members(members: Record<string, MemberReference>): Member[] {
    return Object.entries(members).map(([name, reference]) => {
      const traits = reference.traits ?? {}
      let shapeId: ShapeID
      try {
        shapeId = this.shape(reference.target)
      } catch (error) {
        throw new Error(`member ${name}: ${(error as Error).message}`)
      }
      const [location, wireName] = memberLocation(traits)
      const member: Member = { name, shape: shapeId, location }
      if (trait.required in traits) {
        member.required = true
      }
      if (wireName) {
        member.wireName = wireName
      }
      const docs = plainText(text(traits[trait.documentation]))
      if (docs) {
        member.docs = docs
      }
      return member
    })
  }
}

/** A prelude shape, such as smithy.api#String; undefined for anything else. */
function preludeShape(id: ShapeID): Shape | undefined {
  if (!id.startsWith(preludeNamespace)) {
    return undefined
  }
  const name = id.slice(preludeNamespace.length)
  if (name === "Unit") {
    return { id, type: "structure" }
  }
  const simpleName = name.replace(/^Primitive/, "")
  const type = simpleTypes[simpleName.charAt(0).toLowerCase() + simpleName.slice(1)]
  return type ? { id, type } : undefined
}

/** Where a member travels in the HTTP request, and its name there. */
function memberLocation(traits: Traits): [MemberLocation, string | undefined] {
  if (trait.httpHeader in traits) {
    return ["header", text(traits[trait.httpHeader])]
  }
  if (trait.httpPrefixHeaders in traits) {
    return ["header", text(traits[trait.httpPrefixHeaders])]
  }
  if (trait.httpQuery in traits) {
    return ["query", text(traits[trait.httpQuery])]
  }
  if (trait.httpQueryParams in traits) {
    return ["query", undefined]
  }
  if (trait.httpLabel in traits) {
    return ["uri", undefined]
  }
  if (trait.httpPayload in traits) {
    return ["payload", undefined]
  }
  return ["body", undefined]
}

/** An enum's values: each member's @enumValue, or its name. */
function enumValues(source: SmithyShape): string[] {
  return Object.entries(source.members ?? {}).map(([name, member]) => {
    const value = member.traits?.[trait.enumValue]
    if (value === undefined) {
      return name
    }
    return typeof value === "string" ? value : JSON.stringify(value)
  })
}

/** A Smithy 1 enum: a string with the @enum trait. */
function legacyEnum(traits: Traits): string[] {
  const definitions = traits[trait.enum] as { value: string }[] | undefined
  return definitions?.map((definition) => definition.value) ?? []
}

function constraints(traits: Traits): Constraints | undefined {
  const length = traits[trait.length] as { min?: number; max?: number } | undefined
  const range = traits[trait.range] as { min?: number; max?: number } | undefined
  const pattern = text(traits[trait.pattern])
  if (!length && !range && !pattern) {
    return undefined
  }
  const result: Constraints = {}
  if (length?.min !== undefined) result.minLength = length.min
  if (length?.max !== undefined) result.maxLength = length.max
  if (range?.min !== undefined) result.min = Number(range.min)
  if (range?.max !== undefined) result.max = Number(range.max)
  if (pattern) result.pattern = pattern
  return result
}

/** The name part of a shape ID: "PutObject" from "com.amazonaws.s3#PutObject". */
export function shapeName(id: string): string {
  const hash = id.indexOf("#")
  return hash < 0 ? id : id.slice(hash + 1)
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

/** The object without its empty-string fields. */
function withoutEmpty<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== "" && v !== undefined),
  ) as Partial<T>
}
