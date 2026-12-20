// The engine's methods: their names, params and results, and which the
// renderer may call. The desktop app and the UI import these types; they are
// written once, here (ontology rule 5).

import type { Category } from "./catalog/categories.ts"
import type { ErrorData } from "./errors.ts"

export { type Category, categories } from "./catalog/categories.ts"

// --- Instances -------------------------------------------------------------

/** An instance's ID: its port, in decimal ("9297"). */
export type InstanceID = string

/** Who started an instance: Slipwork (managed) or someone else (external). */
export type Ownership = "managed" | "external"

/** Where a managed instance's process is in its life. */
export type ProcessState = "stopped" | "starting" | "running" | "stopping" | "exited"

export interface ProcessStatus {
  state: ProcessState
  pid?: number
  /** When the process started, as an ISO 8601 time. */
  started?: string
  /** Why the process exited, when it failed. */
  error?: string
}

export interface InstanceStatus {
  id: InstanceID
  port: number
  ownership: Ownership
  /** The release the instance reports, when it reports one: "1.0.1296". */
  release?: string
  /**
   * The release whose catalog the instance uses: its own, or the newest one
   * when its own has none (rule 4). Different from `release` means assumed.
   */
  catalog: string
  /** Managed instances only. */
  process?: ProcessStatus
  healthy: boolean
  /** Why the instance can't be reached, when it can't. */
  error?: string
  /** The instance's HTTPS endpoint: "https://127.0.0.1:9297". */
  endpoint?: string
  /** The region its run folder names: "us-east-1". */
  region?: string
  /** Its run folder: ~/.aws/emulator/<port>. */
  runDir?: string
}

export interface PortParams {
  port: number
}

export interface InstanceParams {
  instance: InstanceID
}

export interface LogLine {
  seq: number
  text: string
}

export interface LogsParams {
  instance: InstanceID
  /** Return lines after this sequence number; -1 for all kept lines. */
  after: number
}

export interface LogsResult {
  /** Changes when the instance restarts, so the app knows to start over. */
  epoch: string
  lines: LogLine[]
}

/** New log lines from a managed instance, for subscribers to its log topic. */
export interface InstanceLog {
  instance: InstanceID
  epoch: string
  lines: LogLine[]
}

export interface Topic {
  topic: "instance.log"
  /** The instance whose log to follow. */
  key: InstanceID
}

// --- Services, operations and shapes ------------------------------------

/** A service's ID: its Smithy sdkId, lowercased, without spaces ("s3"). */
export type ServiceID = string

/** A shape's ID: its Smithy shape ID ("com.amazonaws.s3#CORSRule"). */
export type ShapeID = string

export type ShapeType =
  | "structure"
  | "union"
  | "list"
  | "map"
  | "string"
  | "enum"
  | "integer"
  | "long"
  | "double"
  | "boolean"
  | "timestamp"
  | "blob"
  | "document"

/** Where a member travels in the HTTP request. */
export type MemberLocation = "body" | "header" | "query" | "uri" | "payload"

export interface Member {
  name: string
  shape: ShapeID
  required?: boolean
  location: MemberLocation
  /** The name on the wire, when it differs from the member's name. */
  wireName?: string
  docs?: string
}

export interface Constraints {
  minLength?: number
  maxLength?: number
  min?: number
  max?: number
  pattern?: string
}

export interface Shape {
  id: ShapeID
  type: ShapeType
  members?: Member[]
  /** A list's element shape. */
  element?: ShapeID
  /** A map's key shape; its value shape is `element`. */
  key?: ShapeID
  enum?: string[]
  constraints?: Constraints
  streaming?: boolean
  docs?: string
}

export interface Pagination {
  inputToken?: string
  outputToken?: string
  items?: string
  pageSize?: string
}

export interface OperationDescription {
  name: string
  /** Whether the release has code for it (not a promise that it's correct). */
  implemented: boolean
  input?: ShapeID
  output?: ShapeID
  errors?: ShapeID[]
  pagination?: Pagination
  /** Smithy's @readonly: the operation changes nothing. */
  readonly?: boolean
  docs?: string
}

/**
 * A model resource: a thing a service manages, as its Smithy model binds it,
 * with its identifiers and lifecycle operations. Many AWS models bind none.
 */
export interface ModelResource {
  /** The resource's shape name: "FunctionResource". */
  name: string
  /** Each identifier's name and shape. */
  identifiers: Record<string, ShapeID>
  create?: string
  put?: string
  read?: string
  update?: string
  delete?: string
  list?: string
  /** Its other operations, instance and collection ones. */
  operations: string[]
}

export interface ServiceSummary {
  service: ServiceID
  name: string
  /** The group AWS's console puts it in (ontology rule 11). */
  category: Category
  operations: number
  notImplemented: number
}

export interface ServiceList {
  /** The release whose catalog this is. */
  catalog: string
  services: ServiceSummary[]
}

export interface ServiceParams {
  instance: InstanceID
  service: ServiceID
}

export interface ServiceDescription {
  catalog: string
  service: ServiceID
  name: string
  /** The Smithy protocol: "awsJson1_0", "restXml", … */
  protocol: string
  apiVersion: string
  docs?: string
  operations: OperationDescription[]
  resources: ModelResource[]
}

export interface ShapesParams {
  instance: InstanceID
  service: ServiceID
  /** The shapes wanted; the answer adds every shape they reach. */
  ids: ShapeID[]
}

export interface ResourceTypeCoverage {
  /** CloudFormation's name: "AWS::S3::Bucket". */
  resourceType: string
  /** Whether the release's CloudFormation creates it. */
  created: boolean
}

export interface ResourceTypeList {
  catalog: string
  resourceTypes: ResourceTypeCoverage[]
}

// --- Calls -----------------------------------------------------------------

export interface Call {
  instance: InstanceID
  service: ServiceID
  operation: string
  input?: unknown
}

export interface CallResult {
  output: unknown
  requestId?: string
  durationMs: number
}

export interface UploadParams {
  instance: InstanceID
  bucket: string
  key: string
  /** A file the person chose; only the main process sets it. */
  path: string
  contentType?: string
}

export interface DownloadParams {
  instance: InstanceID
  bucket: string
  key: string
  /** Where the person chose to save it; only the main process sets it. */
  path: string
}

export interface DownloadResult {
  size: number
}

/** One object, or one version of it. */
export interface ObjectParams {
  instance: InstanceID
  bucket: string
  key: string
  versionId?: string
}

export interface ReadObjectParams extends ObjectParams {
  /** At most this many bytes, from the start: 1 to 1 MiB (the default: 256 KiB). */
  maxBytes?: number
}

/** The start of an object, for showing it without saving it. */
export interface ObjectStart {
  /** The bytes read, as base64. */
  base64: string
  /** The whole object's size. */
  size: number
  /** Whether the object is longer than what was read. */
  truncated: boolean
  contentType?: string
}

export interface PutTextParams {
  instance: InstanceID
  bucket: string
  key: string
  /** The object's whole body, as UTF-8; at most 10 MiB. */
  text: string
  contentType?: string
}

export interface PresignParams extends ObjectParams {
  /** How long the URL works, in seconds: 1 to 604800 (7 days, SigV4's limit). */
  expiresIn: number
}

export interface PresignResult {
  url: string
}

// --- Assemblies and deployments -----------------------------------------
// Every method here takes a path, so only the main process may call it, with
// a folder the person chose (ontology rule 7).

/** One resource of an assembly, with whether the instance's release creates its type. */
export interface CheckedResource {
  /** The stack template, relative to the assembly. */
  template: string
  logicalId: string
  /** The construct path the CDK recorded (aws:cdk:path), when it did. */
  path?: string
  /** The type the template declares, such as Custom::CDKBucketDeployment. */
  type: string
  /** A custom resource: CloudFormation sends it to its provider. */
  custom: boolean
  /** Whether the release creates its type; absent with no catalog. */
  created?: boolean
}

export interface AssemblyParams {
  instance: InstanceID
  /** A synthesized assembly (cdk.out) the person chose. */
  assembly: string
}

export interface AssemblyCheck {
  catalog: string
  resources: CheckedResource[]
}

export interface StripParams {
  assembly: string
  /** A folder the person chose: empty, or one an earlier strip wrote. */
  destination: string
  /** Logical IDs of custom resources to keep. */
  keep?: string[]
}

/** One custom resource removed from (or kept in) a template. */
export interface StrippedResource {
  /** The template, relative to the assembly. */
  template: string
  logicalId: string
  type: string
}

/** A stack Output removed because it read a stripped resource. */
export interface DroppedOutput {
  template: string
  outputId: string
}

/** A resource or Output that still needs a stripped custom resource's value. */
export interface Blocker {
  template: string
  /** A resource's logical ID, or "Outputs.<id>" for an Output. */
  logicalId: string
  /** The stripped resources it reads, or "<NestedStack>.Outputs.<id>" for a dropped nested Output. */
  uses: string[]
  /** Why an Output blocks instead of being dropped; absent for resources. */
  reason?: string
}

export interface StripReport {
  stripped: StrippedResource[]
  /** Custom resources left in place because the person asked to keep them. */
  kept: StrippedResource[]
  dropped: DroppedOutput[]
  blockers: Blocker[]
}

export interface DeployParams extends AssemblyParams {
  /** The person confirmed updating stacks that already exist (rule 8). */
  confirmUpdate?: boolean
}

export interface DeployedStack {
  name: string
  outputs: Record<string, string>
}

export interface DeployResult {
  stacks: DeployedStack[]
  /**
   * Resources whose type the release doesn't create, and every custom
   * resource: listed even though CloudFormation reported success (rule 9).
   */
  notCreated: CheckedResource[]
  customResources: CheckedResource[]
}

/** One line of a deployment's progress, as the CDK toolkit reports it. */
export interface DeploymentProgress {
  instance: InstanceID
  level: "info" | "warn" | "error" | "result"
  message: string
}

// --- The engine ------------------------------------------------------------

export interface MethodInfo {
  name: MethodName
  /** Only the main process may call it: it takes a file path. */
  mainOnly: boolean
  /** The app confirms with the person before calling it. */
  destructive: boolean
}

export interface HelloResult {
  version: string
  /** Whether an aws-emulator binary is here, so the app can start instances. */
  canManage: boolean
  /** The releases Slipwork has a catalog for, oldest first: ["1.0.1296", "1.0.1325"]. */
  catalogs: string[]
  methods: MethodInfo[]
}

/** No params. */
export type Empty = Record<string, never>

/** Every method the engine serves, with its params and result. */
export interface Methods {
  "engine.hello": { params: Empty; result: HelloResult }
  subscribe: { params: Topic; result: Empty }
  unsubscribe: { params: Topic; result: Empty }
  "instances.list": { params: Empty; result: InstanceStatus[] }
  "instances.start": { params: PortParams; result: InstanceStatus }
  "instances.attach": { params: PortParams; result: InstanceStatus }
  "instances.stop": { params: InstanceParams; result: InstanceStatus }
  "instances.forget": { params: InstanceParams; result: Empty }
  "instances.logs": { params: LogsParams; result: LogsResult }
  call: { params: Call; result: CallResult }
  "services.list": { params: InstanceParams; result: ServiceList }
  "services.describe": { params: ServiceParams; result: ServiceDescription }
  "shapes.get": { params: ShapesParams; result: Shape[] }
  "resourceTypes.list": { params: InstanceParams; result: ResourceTypeList }
  "s3.upload": { params: UploadParams; result: Empty }
  "s3.download": { params: DownloadParams; result: DownloadResult }
  "s3.read": { params: ReadObjectParams; result: ObjectStart }
  "s3.putText": { params: PutTextParams; result: Empty }
  "s3.presign": { params: PresignParams; result: PresignResult }
  "assembly.check": { params: AssemblyParams; result: AssemblyCheck }
  "assembly.strip": { params: StripParams; result: StripReport }
  "assembly.deploy": { params: DeployParams; result: DeployResult }
}

export type MethodName = keyof Methods

/** Every notification the engine sends, with its params. */
export interface Notifications {
  "instance.log": InstanceLog
  "deployment.progress": DeploymentProgress
}

/**
 * Each method's flags. A Record over MethodName, so adding a method without
 * its flags fails the type-check. `call` isn't destructive as a whole: the app
 * judges each operation (Delete*, Remove*, Terminate*, Purge* need confirming).
 */
export const methodFlags: Record<MethodName, Omit<MethodInfo, "name">> = {
  "engine.hello": { mainOnly: false, destructive: false },
  subscribe: { mainOnly: false, destructive: false },
  unsubscribe: { mainOnly: false, destructive: false },
  "instances.list": { mainOnly: false, destructive: false },
  "instances.start": { mainOnly: false, destructive: false },
  "instances.attach": { mainOnly: false, destructive: false },
  "instances.stop": { mainOnly: false, destructive: true },
  "instances.forget": { mainOnly: false, destructive: false },
  "instances.logs": { mainOnly: false, destructive: false },
  call: { mainOnly: false, destructive: false },
  "services.list": { mainOnly: false, destructive: false },
  "services.describe": { mainOnly: false, destructive: false },
  "shapes.get": { mainOnly: false, destructive: false },
  "resourceTypes.list": { mainOnly: false, destructive: false },
  "s3.upload": { mainOnly: true, destructive: false },
  "s3.download": { mainOnly: true, destructive: false },
  "s3.read": { mainOnly: false, destructive: false },
  "s3.putText": { mainOnly: false, destructive: false },
  "s3.presign": { mainOnly: false, destructive: false },
  "assembly.check": { mainOnly: true, destructive: false },
  "assembly.strip": { mainOnly: true, destructive: false },
  // Updating an existing stack is confirmed through confirmUpdate (rule 8).
  "assembly.deploy": { mainOnly: true, destructive: false },
}

/** Every method with its flags, as engine.hello lists them. */
export function methodInfos(): MethodInfo[] {
  const names = Object.keys(methodFlags) as MethodName[]
  return names.map((name) => ({ name, ...methodFlags[name] }))
}

/** A method's outcome, as it crosses to the app: errors travel as values. */
export type Envelope<T> = { ok: true; result: T } | { ok: false; error: ErrorData }
