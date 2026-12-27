// The engine's methods: their names, params and results, and which the
// renderer may call. The desktop app and the UI import these types; they are
// written once, here, so the app shows what the engine returns and decides
// none of it (ontology rule 5).

import type { Category } from "./catalog/categories.ts"
import type { ErrorData } from "./errors.ts"

export { homeRegions, regionFor, regions } from "./calls/regions.ts"
export { type Category, categories } from "./catalog/categories.ts"

// --- Instances -------------------------------------------------------------

/** An instance's ID: its port, in decimal ("9297"). */
export type InstanceID = string

/** Who started an instance: AWS Emulator UI (managed) or someone else (external). */
export type Ownership = "managed" | "external"

/**
 * How a managed instance runs: as a process (the aws-emulator on the person's
 * PATH) or in a container (Docker's, from the release's image; rule 17).
 */
export type RunsAs = "process" | "container"

/** Where a managed instance's process (or container) is in its life. */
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
  runsAs?: RunsAs
  /** Managed instances only: its process's, or its container's. */
  process?: ProcessStatus
  healthy: boolean
  /** Why the instance can't be reached, when it can't. */
  error?: string
  /** The instance's HTTPS endpoint: "https://127.0.0.1:9297". */
  endpoint?: string
  /**
   * The region its run folder names: "us-east-1". The app calls the instance
   * in it until the person chooses another (rule 16).
   */
  region?: string
  /** Its run folder: ~/.aws/emulator/<port>. */
  runDir?: string
}

export interface PortParams {
  port: number
}

/** A managed instance to start: as a process unless runsAs says otherwise. */
export interface StartParams extends PortParams {
  runsAs?: RunsAs
}

export interface InstanceParams {
  instance: InstanceID
}

/** One instance, in one of its regions (rule 16): "eu-west-1". */
export interface RegionParams extends InstanceParams {
  region: string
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
  /** The first paragraph of its model's documentation, as plain text; none if it has none. */
  docs?: string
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
  /** The protocol the engine calls it with, of those its model offers: "awsJson1_0", "restXml", … */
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

/**
 * An active service: one with a successful write call in the instance's
 * CloudTrail event history (ontology rule 14).
 */
export interface ActiveService {
  service: ServiceID
  /** How many successful write calls the history holds for it. */
  calls: number
  /** When the newest of them happened, as an ISO 8601 time. */
  lastCall: string
}

export interface ActiveServiceList {
  catalog: string
  /** Newest last call first. */
  services: ActiveService[]
}

// --- Calls -----------------------------------------------------------------

export interface Call {
  instance: InstanceID
  /** The region the call is signed for, and so goes to (rule 16). */
  region: string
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
  region: string
  bucket: string
  key: string
  /** A file the person chose; only the main process sets it. */
  path: string
  contentType?: string
}

export interface DownloadParams {
  instance: InstanceID
  region: string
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
  region: string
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
  region: string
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

/** One stack resource of an assembly, with whether the instance's release creates its type. */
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
  /** Whether the release creates its type; absent when its catalog lists no resource types. */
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
}

/** One custom resource removed from a template. */
export interface StrippedResource {
  /** The template, relative to the assembly. */
  template: string
  logicalId: string
  type: string
}

/** A stack Output removed because it read a stripped custom resource. */
export interface DroppedOutput {
  template: string
  outputId: string
}

/** What a strip removed. A strip that something blocks fails, naming what. */
export interface StripReport {
  stripped: StrippedResource[]
  dropped: DroppedOutput[]
}

export interface DeployParams extends AssemblyParams {
  /** The region the stacks are bootstrapped and deployed in (rule 16). */
  region: string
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
   * Stack resources whose type the release doesn't create, and every custom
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

// --- The inbox -------------------------------------------------------------

/**
 * The prefix of every name capture gives what it creates on an instance (its
 * key's alias, queue, role and function), so the app can leave them out where
 * a person picks their own: a function's execution role, say.
 */
export const captureName = "aws-emulator-ui-inbox"

/** The name of capture's forwarder: its Lambda function and that function's IAM role. */
export const captureForwarder = `${captureName}-forwarder`

/** One message the emulator would have delivered to a person, as the engine captured it. */
export interface InboxMessage {
  /** The SQS message ID it arrived as: unique within the instance. */
  id: string
  /** When the engine received it, as an ISO 8601 time. */
  received: string
  /** The region of its user pool, whose setup it came through (rule 15). */
  region: string
  userPoolId: string
  userName: string
  /** Cognito's triggerSource: "CustomEmailSender_SignUp", "CustomSMSSender_ForgotPassword", … */
  trigger: string
  medium: "email" | "sms"
  /** The user's email address or phone number, from the attributes Cognito sent. */
  destination?: string
  /** The code, or for an AdminCreateUser invitation the temporary password. */
  code?: string
  /** Why the code couldn't be decrypted, when it couldn't. */
  error?: string
}

/**
 * Where an instance's capture is. Waiting: on, but the instance has no user
 * pool yet, so capture has set nothing up there (it makes no write call until
 * one exists).
 */
export type CaptureState = "off" | "waiting" | "starting" | "on" | "failed"

/** Whether one user pool's messages reach the inbox. */
export interface PoolCapture {
  /** The pool's region, whose setup captures it (rule 15). */
  region: string
  userPoolId: string
  name: string
  captured: boolean
  /** Why it isn't captured, when it isn't: the pool has its own custom sender trigger. */
  reason?: string
}

/** An instance's capture (ontology rule 15). */
export interface CaptureStatus {
  state: CaptureState
  /** Whether the person may switch it: only on an external instance; a managed one is always on. */
  switchable: boolean
  /** Why setting it up, keeping it up or switching it off failed, when it did. */
  error?: string
  pools: PoolCapture[]
}

export interface InboxResult {
  capture: CaptureStatus
  /** Newest first. */
  messages: InboxMessage[]
}

export interface CaptureParams {
  instance: InstanceID
  /** On sets capture up on the instance; off removes it (an external instance only). */
  on: boolean
}

// --- The engine ------------------------------------------------------------

export interface MethodInfo {
  name: MethodName
  /** Only the main process may call it: it takes a file path. */
  mainOnly: boolean
}

export interface HelloResult {
  version: string
  /** Whether the app can start instances: runsAs isn't empty. */
  canManage: boolean
  /**
   * How this machine can run a managed instance: as a process when an
   * aws-emulator binary is here, in a container when Docker answers.
   */
  runsAs: RunsAs[]
  /**
   * The releases AWS Emulator UI has a catalog for, shipped or downloaded,
   * oldest first: ["1.0.1296", "1.0.1325"].
   */
  catalogs: string[]
  /** Whether the engine can download catalogs: it has a folder to keep them in. */
  canDownload: boolean
}

/** No params. */
export type Empty = Record<string, never>

/** A release whose catalog to download: "1.0.1296" (rule 13). */
export interface CatalogDownloadParams {
  release: string
}

export interface CatalogDownloadResult {
  /** The releases AWS Emulator UI has a catalog for now, shipped or downloaded, oldest first. */
  catalogs: string[]
}

/** Every method the engine serves, with its params and result. */
export interface Methods {
  "engine.hello": { params: Empty; result: HelloResult }
  subscribe: { params: Topic; result: Empty }
  unsubscribe: { params: Topic; result: Empty }
  "instances.list": { params: Empty; result: InstanceStatus[] }
  "instances.start": { params: StartParams; result: InstanceStatus }
  "instances.stop": { params: InstanceParams; result: InstanceStatus }
  "instances.forget": { params: InstanceParams; result: Empty }
  "instances.logs": { params: LogsParams; result: LogsResult }
  call: { params: Call; result: CallResult }
  "services.list": { params: InstanceParams; result: ServiceList }
  "services.describe": { params: ServiceParams; result: ServiceDescription }
  "shapes.get": { params: ShapesParams; result: Shape[] }
  "resourceTypes.list": { params: InstanceParams; result: ResourceTypeList }
  "services.active": { params: RegionParams; result: ActiveServiceList }
  "catalogs.download": { params: CatalogDownloadParams; result: CatalogDownloadResult }
  "s3.upload": { params: UploadParams; result: Empty }
  "s3.download": { params: DownloadParams; result: DownloadResult }
  "s3.read": { params: ReadObjectParams; result: ObjectStart }
  "s3.putText": { params: PutTextParams; result: Empty }
  "s3.presign": { params: PresignParams; result: PresignResult }
  "assembly.check": { params: AssemblyParams; result: AssemblyCheck }
  "assembly.strip": { params: StripParams; result: StripReport }
  "assembly.deploy": { params: DeployParams; result: DeployResult }
  "inbox.list": { params: InstanceParams; result: InboxResult }
  "inbox.capture": { params: CaptureParams; result: CaptureStatus }
  "inbox.clear": { params: InstanceParams; result: Empty }
}

export type MethodName = keyof Methods

/** Every notification the engine sends, with its params. */
export interface Notifications {
  "instance.log": InstanceLog
  "deployment.progress": DeploymentProgress
}

/**
 * Each method's flags. A Record over MethodName, so adding a method without
 * its flags fails the type-check.
 */
export const methodFlags: Record<MethodName, Omit<MethodInfo, "name">> = {
  "engine.hello": { mainOnly: false },
  subscribe: { mainOnly: false },
  unsubscribe: { mainOnly: false },
  "instances.list": { mainOnly: false },
  "instances.start": { mainOnly: false },
  "instances.stop": { mainOnly: false },
  "instances.forget": { mainOnly: false },
  "instances.logs": { mainOnly: false },
  call: { mainOnly: false },
  "services.list": { mainOnly: false },
  "services.describe": { mainOnly: false },
  "shapes.get": { mainOnly: false },
  "resourceTypes.list": { mainOnly: false },
  "services.active": { mainOnly: false },
  // Takes a release, not a path: the engine chooses where the catalog goes.
  "catalogs.download": { mainOnly: false },
  "s3.upload": { mainOnly: true },
  "s3.download": { mainOnly: true },
  "s3.read": { mainOnly: false },
  "s3.putText": { mainOnly: false },
  "s3.presign": { mainOnly: false },
  "assembly.check": { mainOnly: true },
  "assembly.strip": { mainOnly: true },
  "assembly.deploy": { mainOnly: true },
  "inbox.list": { mainOnly: false },
  "inbox.capture": { mainOnly: false },
  "inbox.clear": { mainOnly: false },
}

/** Every method with its flags, for the desktop app's checks on what the renderer calls. */
export function methodInfos(): MethodInfo[] {
  const names = Object.keys(methodFlags) as MethodName[]
  return names.map((name) => ({ name, ...methodFlags[name] }))
}

/** A method's outcome, as it crosses to the app: errors travel as values. */
export type Envelope<T> = { ok: true; result: T } | { ok: false; error: ErrorData }
