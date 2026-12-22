// Turns a service's Smithy model into what the AWS SDK for JavaScript needs to
// call it: the SDK's schemas (the arrays its generated clients ship, which tell
// its protocols how to write an input and read an output), the wire protocol,
// the name to sign with and the service's errors. With these, one client
// (clients.ts) calls any operation of any service, from the model alone.
//
// The SDK's schema format is internal to the SDK: an SDK update may change it.
// test/protocols.test.ts sends an operation over every protocol against the
// real emulator, so such a change fails loudly.

import {
  AwsEc2QueryProtocol,
  AwsJson1_0Protocol,
  AwsJson1_1Protocol,
  AwsQueryProtocol,
  AwsRestJsonProtocol,
  AwsRestXmlProtocol,
  AwsSmithyRpcV2CborProtocol,
} from "@aws-sdk/core/protocols"
import { Command, ServiceException } from "@smithy/core/client"
import { TypeRegistry } from "@smithy/core/schema"

import type { SmithyDocument, SmithyShape } from "../catalog/smithy.ts"

/**
 * One of the SDK's schemas: a number for a plain simple type, the string
 * "unit" for no input or output, or an array the SDK reads by position.
 */
type SdkSchema = number | string | unknown[]

/** Traits, as Smithy writes them or as the SDK's schemas carry them. */
type Traits = Record<string, unknown>

/** A Command class for one operation: new OperationCommand(input). */
type CommandClass = new (input: object) => object

/** The SDK's first array element: what an array schema describes. */
const schemaTag = {
  simple: 0,
  list: 1,
  map: 2,
  structure: 3,
  union: 4,
  error: -3,
  operation: 9,
} as const

/** The SDK's codes for simple types. */
const typeCode = {
  string: 0,
  number: 1,
  boolean: 2,
  timestamp: 4,
  dateTime: 5,
  httpDate: 6,
  epochSeconds: 7,
  document: 15,
  bigInteger: 17,
  bigDecimal: 19,
  blob: 21,
  streamingBlob: 42,
} as const

/** A timestamp's code, by its smithy.api#timestampFormat. */
const timestampCodes: Record<string, number> = {
  "date-time": typeCode.dateTime,
  "http-date": typeCode.httpDate,
  "epoch-seconds": typeCode.epochSeconds,
}

/** Smithy traits the SDK keeps as a flag: 1 when present. */
const flagTraits = new Set([
  "smithy.api#eventHeader",
  "smithy.api#eventPayload",
  "smithy.api#hostLabel",
  "smithy.api#httpLabel",
  "smithy.api#httpPayload",
  "smithy.api#httpQueryParams",
  "smithy.api#httpResponseCode",
  "smithy.api#idempotencyToken",
  "smithy.api#idempotent",
  "smithy.api#sensitive",
  "smithy.api#sparse",
  "smithy.api#streaming",
  "smithy.api#xmlAttribute",
  "smithy.api#xmlFlattened",
])

/** Smithy traits the SDK keeps with their value as is. */
const valueTraits = new Set([
  "smithy.api#error",
  "smithy.api#httpError",
  "smithy.api#httpHeader",
  "smithy.api#httpPrefixHeaders",
  "smithy.api#httpQuery",
  "smithy.api#jsonName",
  "smithy.api#mediaType",
  "smithy.api#xmlName",
  "aws.protocols#ec2QueryName",
])

/** The SDK's traits for a shape or member, or 0 when it has none the SDK reads. */
function sdkTraits(traits: Traits | undefined): Traits | 0 {
  const converted: Traits = {}
  for (const [id, value] of Object.entries(traits ?? {})) {
    const name = id.split("#")[1]
    if (flagTraits.has(id)) {
      converted[name] = 1
    } else if (valueTraits.has(id)) {
      converted[name] = value
    } else if (id === "smithy.api#xmlNamespace") {
      const namespace = value as { uri: string; prefix?: string }
      converted.xmlNamespace = [namespace.prefix ?? "", namespace.uri]
    } else if (id === "smithy.api#http") {
      const http = value as { method: string; uri: string; code?: number }
      converted.http = [http.method, http.uri, http.code ?? 200]
    } else if (id === "smithy.api#endpoint") {
      converted.endpoint = [(value as { hostPrefix: string }).hostPrefix]
    } else if (id === "aws.protocols#awsQueryError") {
      const error = value as { code: string; httpResponseCode: number }
      converted.awsQueryError = [error.code, error.httpResponseCode]
    }
  }
  return Object.keys(converted).length > 0 ? converted : 0
}

/** Smithy's prelude shapes, by the simple type each is. */
const preludeTypes: Record<string, string> = {
  "smithy.api#BigDecimal": "bigDecimal",
  "smithy.api#BigInteger": "bigInteger",
  "smithy.api#Blob": "blob",
  "smithy.api#Boolean": "boolean",
  "smithy.api#Byte": "byte",
  "smithy.api#Document": "document",
  "smithy.api#Double": "double",
  "smithy.api#Float": "float",
  "smithy.api#Integer": "integer",
  "smithy.api#Long": "long",
  "smithy.api#PrimitiveBoolean": "boolean",
  "smithy.api#PrimitiveByte": "byte",
  "smithy.api#PrimitiveDouble": "double",
  "smithy.api#PrimitiveFloat": "float",
  "smithy.api#PrimitiveInteger": "integer",
  "smithy.api#PrimitiveLong": "long",
  "smithy.api#PrimitiveShort": "short",
  "smithy.api#Short": "short",
  "smithy.api#String": "string",
  "smithy.api#Timestamp": "timestamp",
}

/** The SDK's code for a simple shape. */
function simpleTypeCode(shape: SmithyShape): number {
  switch (shape.type) {
    case "string":
    case "enum":
      return typeCode.string
    case "byte":
    case "short":
    case "integer":
    case "long":
    case "float":
    case "double":
    case "intEnum":
      return typeCode.number
    case "boolean":
      return typeCode.boolean
    case "bigInteger":
      return typeCode.bigInteger
    case "bigDecimal":
      return typeCode.bigDecimal
    case "document":
      return typeCode.document
    case "blob":
      return shape.traits?.["smithy.api#streaming"] ? typeCode.streamingBlob : typeCode.blob
    case "timestamp": {
      const format = shape.traits?.["smithy.api#timestampFormat"] as string | undefined
      return timestampCodes[format ?? ""] ?? typeCode.timestamp
    }
    default:
      throw new Error(`${shape.type} is not a simple type`)
  }
}

/** The wire protocols the engine speaks, in the order it prefers them. */
const protocols: [trait: string, protocol: unknown][] = [
  ["aws.protocols#awsJson1_0", AwsJson1_0Protocol],
  ["aws.protocols#awsJson1_1", AwsJson1_1Protocol],
  ["aws.protocols#restJson1", AwsRestJsonProtocol],
  ["aws.protocols#restXml", AwsRestXmlProtocol],
  ["aws.protocols#awsQuery", AwsQueryProtocol],
  ["aws.protocols#ec2Query", AwsEc2QueryProtocol],
  ["smithy.protocols#rpcv2Cbor", AwsSmithyRpcV2CborProtocol],
]

/**
 * One service, ready for the SDK: its protocol, its signing name, its errors,
 * and the SDK's schema and Command class of each operation, built when first
 * called.
 */
export class SdkService {
  /** The service shape's namespace: com.amazonaws.s3. */
  readonly namespace: string
  /** The service shape's name: AmazonS3. */
  readonly name: string
  /** The service's sdkId: S3. */
  readonly sdkId: string
  /** The trait of the protocol the engine speaks to it: aws.protocols#restXml. */
  readonly protocolTrait: string
  /** The SDK's class for that protocol. */
  readonly protocol: unknown
  /** The name SigV4 signs with: s3, or cloudfront-keyvaluestore. */
  readonly signingName: string
  /** The service's errors, so a failed call throws an error named after its code. */
  readonly errors: TypeRegistry
  private readonly service: SmithyShape
  private readonly shapes: Record<string, SmithyShape>
  private readonly schemas = new Map<string, SdkSchema>()
  private readonly commands = new Map<string, CommandClass>()

  /**
   * document is the service's merged Smithy model. protocolTrait picks one of
   * the protocols the model offers; by default the engine's first choice.
   */
  constructor(document: SmithyDocument, protocolTrait?: string) {
    const entry = Object.entries(document.shapes).find(([, shape]) => shape.type === "service")
    if (!entry) {
      throw new Error("the model has no service shape")
    }
    const [id, service] = entry
    ;[this.namespace, this.name] = id.split("#")
    this.service = service
    this.shapes = document.shapes
    const traits = service.traits ?? {}
    const awsService = traits["aws.api#service"] as { sdkId: string } | undefined
    this.sdkId = awsService?.sdkId ?? this.name
    const offered = protocols.filter(([trait]) => trait in traits)
    const chosen = protocolTrait ? offered.find(([trait]) => trait === protocolTrait) : offered[0]
    if (!chosen) {
      throw new Error(`${id} offers no protocol the engine speaks`)
    }
    ;[this.protocolTrait, this.protocol] = chosen
    const sigv4 = traits["aws.auth#sigv4"] as { name: string } | undefined
    this.signingName = sigv4?.name ?? this.sdkId.toLowerCase()
    this.errors = this.registerErrors()
  }

  /** What the protocol's constructor needs to know about the service. */
  protocolSettings(): Traits {
    const traits = this.service.traits ?? {}
    const xmlNamespace = traits["smithy.api#xmlNamespace"] as { uri: string } | undefined
    return {
      defaultNamespace: this.namespace,
      errorTypeRegistries: [this.errors],
      version: this.service.version,
      serviceTarget: this.name,
      awsQueryCompatible: "aws.protocols#awsQueryCompatible" in traits,
      xmlNamespace: xmlNamespace?.uri,
    }
  }

  /** The operation's Command class; undefined when the model has no such operation. */
  command(operation: string): CommandClass | undefined {
    const cached = this.commands.get(operation)
    if (cached) {
      return cached
    }
    const shape = this.shapes[`${this.namespace}#${operation}`]
    if (shape?.type !== "operation") {
      return undefined
    }
    const schema = [
      schemaTag.operation,
      this.namespace,
      operation,
      sdkTraits(shape.traits),
      this.schema(shape.input?.target ?? "smithy.api#Unit"),
      this.schema(shape.output?.target ?? "smithy.api#Unit"),
    ]
    const OperationCommand = Command.classBuilder()
      .s(this.name, operation, {})
      .n(`${this.name}Client`, `${operation}Command`)
      .sc(schema as never)
      .build() as unknown as CommandClass
    this.commands.set(operation, OperationCommand)
    return OperationCommand
  }

  /**
   * A registry of every error the model names, plus the base error the SDK
   * throws for a code the model doesn't name.
   *
   * The SDK also keeps a registry per namespace for the whole process, and
   * falls back to it. Each protocol copies this service's own registry first
   * when it's made, so this release's errors win over any other release's of
   * the same namespace; that's why every error is registered here, before any
   * client exists, rather than as operations are first called.
   */
  private registerErrors(): TypeRegistry {
    const registry = new TypeRegistry(this.namespace)
    const syntheticNamespace = `smithy.ts.sdk.synthetic.${this.namespace}`
    const base = [schemaTag.error, syntheticNamespace, `${this.name}ServiceException`, 0, [], []]
    registry.registerError(base as never, class extends ServiceException {})
    for (const [id, shape] of Object.entries(this.shapes)) {
      const fault = shape.traits?.["smithy.api#error"] as "client" | "server" | undefined
      if (fault !== undefined) {
        registry.registerError(this.schema(id) as never, errorClass(id.split("#")[1], fault))
      }
    }
    return registry
  }

  /** The SDK's schema for a shape, built once: shapes can refer to themselves. */
  private schema(id: string): SdkSchema {
    if (id === "smithy.api#Unit") {
      return "unit"
    }
    const cached = this.schemas.get(id)
    if (cached !== undefined) {
      return cached
    }
    const preludeType = preludeTypes[id]
    const shape: SmithyShape | undefined = preludeType ? { type: preludeType } : this.shapes[id]
    if (!shape) {
      throw new Error(`the model has no shape ${id}`)
    }
    const [namespace, name] = id.split("#")
    const traits = sdkTraits(shape.traits)
    switch (shape.type) {
      case "structure":
      case "union": {
        const isError = shape.traits?.["smithy.api#error"] !== undefined
        const tag =
          shape.type === "union" ? schemaTag.union : isError ? schemaTag.error : schemaTag.structure
        const memberNames: string[] = []
        const memberSchemas: SdkSchema[] = []
        const schema = [tag, namespace, name, traits, memberNames, memberSchemas]
        // Cached before its members, so a member referring back finds it.
        this.schemas.set(id, schema)
        for (const [memberName, member] of Object.entries(shape.members ?? {})) {
          memberNames.push(memberName)
          memberSchemas.push(this.memberSchema(member.target, member.traits))
        }
        return schema
      }
      case "list":
      case "set": {
        const schema: unknown[] = [schemaTag.list, namespace, name, traits, 0]
        this.schemas.set(id, schema)
        const member = shape.member as { target: string; traits?: Traits }
        schema[4] = this.memberSchema(member.target, member.traits)
        return schema
      }
      case "map": {
        const schema: unknown[] = [schemaTag.map, namespace, name, traits, 0, 0]
        this.schemas.set(id, schema)
        const key = shape.key as { target: string; traits?: Traits }
        const value = shape.value as { target: string; traits?: Traits }
        schema[4] = this.memberSchema(key.target, key.traits)
        schema[5] = this.memberSchema(value.target, value.traits)
        return schema
      }
      default: {
        const code = simpleTypeCode(shape)
        // A simple shape with traits the SDK reads, such as a mediaType,
        // needs the long form; otherwise its code is enough.
        const schema = traits ? [schemaTag.simple, namespace, name, traits, code] : code
        this.schemas.set(id, schema)
        return schema
      }
    }
  }

  /** A member's schema: its shape's, with the member's own traits. */
  private memberSchema(shapeId: string, traits: Traits | undefined): SdkSchema {
    const format = traits?.["smithy.api#timestampFormat"] as string | undefined
    // A member's timestamp format replaces its shape's.
    const schema = format ? timestampCodes[format] : this.schema(shapeId)
    const memberTraits = sdkTraits(traits)
    return memberTraits ? [schema, memberTraits] : schema
  }
}

/**
 * An error class per modelled error, so a thrown error is named after its code.
 * fault says whose fault it is: the caller's (client) or the service's (server).
 */
function errorClass(name: string, fault: "client" | "server"): typeof ServiceException {
  return class extends ServiceException {
    constructor(options: object) {
      super({ name, $fault: fault, ...options } as never)
    }
  }
}

/** Each model's SdkService, built once. */
const services = new WeakMap<SmithyDocument, SdkService>()

/** The model's SdkService, with the engine's protocol of choice. */
export function sdkServiceFor(document: SmithyDocument): SdkService {
  let service = services.get(document)
  if (!service) {
    service = new SdkService(document)
    services.set(document, service)
  }
  return service
}
