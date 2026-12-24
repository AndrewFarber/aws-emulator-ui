// Lambda: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import { bytesToBase64, EngineError, sdkCall, textToBase64 } from "../client"
import type { ServiceRole } from "../iam/client"
import type { Jsonified, Lambda } from "../sdk"
import { sqs } from "../sqs/client"
import { allowsApi } from "./invoke-permission"
import {
  lambdaIsSettling,
  toLambdaAlias,
  toLambdaEventSourceMapping,
  toLambdaFunction,
  toLambdaInvocation,
  toLambdaVersion,
} from "./map"

export { lambdaIsSettling } from "./map"

/** AWS Lambda's service ID. */
const lambdaService = "lambda"

/** A function's configuration, as its list and page show it. */
export type LambdaFunction = {
  name: string
  arn: string
  /** Zip (a .zip package and a runtime) or Image (a container image). */
  packageType: string
  /** Empty for a container image, which brings its own runtime. */
  runtime: string
  handler?: string
  role: string
  description: string
  memory: number
  timeout: number
  lastModified: string
  /** Pending, Active, Inactive or Failed. */
  state: string
  stateReason?: string
  /** InProgress, Successful or Failed, after the last update. */
  lastUpdateStatus: string
  lastUpdateReason?: string
  environment: Record<string, string>
  codeSize: number
  /** The CloudWatch Logs group the function writes to. */
  logGroup: string
}

/** A function with its code: the image it runs, for a container image function. */
export type LambdaFunctionDetails = LambdaFunction & { imageUri?: string }

/** A function's code: a .zip package's bytes and runtime, or a container image. */
export type LambdaCode =
  | { packageType: "Zip"; runtime: string; handler: string; zipFile: Uint8Array<ArrayBuffer> }
  | { packageType: "Image"; imageUri: string }

/** What the create form sends. */
export type LambdaNewFunction = {
  name: string
  role: string
  memory: number
  timeout: number
  environment: Record<string, string>
  code: LambdaCode
}

/** What the configuration form changes. Handler applies to a .zip function only. */
export type LambdaConfigurationChange = {
  description: string
  role: string
  handler?: string
  memory: number
  timeout: number
  environment: Record<string, string>
}

/** One synchronous invocation's answer. */
export type LambdaInvocation = {
  statusCode: number
  /** Handled or Unhandled when the function failed; the payload then describes the error. */
  functionError?: string
  /** The response payload as text (usually JSON). */
  payload: string
  /** The last 4 KB of the invocation's log, decoded. */
  logTail?: string
  executedVersion?: string
}

/** One version of a function: $LATEST, or a number PublishVersion made. */
export type LambdaVersion = {
  version: string
  description: string
  lastModified: string
  arn: string
}

/** A name that points at one version of a function. */
export type LambdaAlias = { name: string; version: string; description: string; arn: string }

/** An event source mapping: a queue or stream that Lambda reads and invokes a function with. */
export type LambdaEventSourceMapping = {
  uuid: string
  sourceArn: string
  batchSize: number
  /** Creating, Enabled, Disabled, Enabling, Disabling, Updating or Deleting. */
  state: string
  lastProcessingResult?: string
  lastModified?: string
}

/** What the trigger form sends: the queue, and how many messages one invocation gets at most. */
export type LambdaSqsMappingRequest = { queueUrl: string; batchSize: number }

/** The basic execution role the create form offers when the account has no roles. */
export const lambdaBasicRoleName = "emulator-ui-lambda-role"

/** The basic execution role: Lambda may assume it, and it lets a function write its logs. */
export const lambdaBasicRole: ServiceRole = {
  name: lambdaBasicRoleName,
  service: "lambda.amazonaws.com",
  description: "Lets Lambda functions run and write their logs (made by AWS Emulator UI)",
  permissions: {
    managedPolicyArn: "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
  },
}

/** The AWS managed policy that lets Lambda read an SQS queue for a function (and write logs). */
export const lambdaSqsExecutionPolicy =
  "arn:aws:iam::aws:policy/service-role/AWSLambdaSQSQueueExecutionRole"

/** How long to wait for a function to settle after a create or an update. */
const lambdaSettleTimeoutMs = 60_000

/** How often to look while waiting. */
const lambdaSettlePollMs = 500

/** The Environment member. An empty map clears every variable on an update. */
function lambdaEnvironment(variables: Record<string, string>) {
  return { Environment: { Variables: variables } }
}

/** The members of CreateFunction that say what the code is and how it runs. */
type LambdaCodeMembers = Pick<
  Jsonified<Lambda.CreateFunctionRequest>,
  "PackageType" | "Runtime" | "Handler" | "Code"
>

/**
 * The execute-api ARN that covers every route of an API, for a Lambda
 * permission's SourceArn. Region and account come from the function's ARN
 * (arn:aws:lambda:<region>:<account>:function:<name>), which the API shares.
 */
function apiSourceArn(functionArn: string, apiId: string): string {
  const parts = functionArn.split(":")
  const region = parts[3]
  const account = parts[4]
  return `arn:aws:execute-api:${region}:${account}:${apiId}/*`
}

/** Whether an error is Lambda answering with this error code. */
function isLambdaError(err: unknown, code: string): boolean {
  return err instanceof EngineError && err.code === code
}

export const lambda = {
  /**
   * Whether a function's resource policy lets an API Gateway API (HTTP or
   * REST) invoke it (GetPolicy); a function with no policy at all doesn't.
   */
  apiInvokeAllowed: async (
    where: RegionParams,
    functionArn: string,
    apiId: string,
  ): Promise<boolean> => {
    try {
      const output = await sdkCall<Lambda.GetPolicyRequest, Lambda.GetPolicyResponse>(
        where,
        "lambda",
        "GetPolicy",
        { FunctionName: functionArn },
      )
      return allowsApi(output.Policy ?? "", functionArn, apiId)
    } catch (err) {
      if (isLambdaError(err, "ResourceNotFoundException")) return false
      throw err
    }
  },

  /**
   * Lets an API Gateway API invoke a function, with a statement in the
   * function's resource policy (AddPermission). A statement already there for
   * this API is kept.
   */
  allowApiInvoke: async (where: RegionParams, functionArn: string, apiId: string) => {
    try {
      await sdkCall<Lambda.AddPermissionRequest, Lambda.AddPermissionResponse>(
        where,
        "lambda",
        "AddPermission",
        {
          FunctionName: functionArn,
          StatementId: `apigateway-${apiId}`,
          Action: "lambda:InvokeFunction",
          Principal: "apigateway.amazonaws.com",
          SourceArn: apiSourceArn(functionArn, apiId),
        },
      )
    } catch (err) {
      // An earlier integration of this API already added the statement.
      if (!isLambdaError(err, "ResourceConflictException")) throw err
    }
  },

  /** Every function, following NextMarker. */
  listFunctions: async (where: RegionParams): Promise<LambdaFunction[]> => {
    const functions: LambdaFunction[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<Lambda.ListFunctionsRequest, Lambda.ListFunctionsResponse>(
        where,
        lambdaService,
        "ListFunctions",
        { MaxItems: 50, ...(marker ? { Marker: marker } : {}) },
      )
      functions.push(...(output.Functions ?? []).map(toLambdaFunction))
      marker = output.NextMarker ?? undefined
    } while (marker)
    // ListFunctions leaves out State and LastUpdateStatus (on AWS too), so
    // each function's own configuration fills them in.
    const configured = await Promise.all(
      // A function deleted meanwhile keeps the row ListFunctions gave.
      functions.map((fn) => lambda.getConfiguration(where, fn.name).catch(() => fn)),
    )
    return configured.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One function's configuration, with its state. */
  getConfiguration: async (where: RegionParams, name: string): Promise<LambdaFunction> => {
    const output = await sdkCall<
      Lambda.GetFunctionConfigurationRequest,
      Lambda.FunctionConfiguration
    >(where, lambdaService, "GetFunctionConfiguration", { FunctionName: name })
    return toLambdaFunction(output)
  },

  /** One function's configuration, and the image it runs. */
  getFunction: async (where: RegionParams, name: string): Promise<LambdaFunctionDetails> => {
    const output = await sdkCall<Lambda.GetFunctionRequest, Lambda.GetFunctionResponse>(
      where,
      lambdaService,
      "GetFunction",
      { FunctionName: name },
    )
    if (!output.Configuration) {
      throw new Error(`Lambda returned no configuration for function ${name}`)
    }
    return {
      ...toLambdaFunction(output.Configuration),
      imageUri: output.Code?.ImageUri ?? undefined,
    }
  },

  /**
   * Waits until a function is neither being created nor updated: Lambda refuses
   * to invoke or change it until then. Throws when it settles as Failed.
   */
  waitUntilSettled: async (where: RegionParams, name: string): Promise<LambdaFunction> => {
    const deadline = Date.now() + lambdaSettleTimeoutMs
    while (true) {
      const f = await lambda.getConfiguration(where, name)
      if (f.state === "Failed") {
        throw new Error(f.stateReason ?? `Function ${name} failed to create`)
      }
      if (f.lastUpdateStatus === "Failed") {
        throw new Error(f.lastUpdateReason ?? `The update of function ${name} failed`)
      }
      if (!lambdaIsSettling(f)) return f
      if (Date.now() > deadline) {
        throw new Error(`Function ${name} is still ${f.state}; try again in a moment`)
      }
      await new Promise((resolve) => setTimeout(resolve, lambdaSettlePollMs))
    }
  },

  /** Creates a function, then waits until it can be invoked. */
  createFunction: async (where: RegionParams, fn: LambdaNewFunction) => {
    const code: LambdaCodeMembers =
      fn.code.packageType === "Zip"
        ? {
            PackageType: "Zip",
            Runtime: fn.code.runtime as Lambda.Runtime,
            Handler: fn.code.handler,
            Code: { ZipFile: bytesToBase64(fn.code.zipFile.buffer) },
          }
        : { PackageType: "Image", Code: { ImageUri: fn.code.imageUri } }
    await sdkCall<Lambda.CreateFunctionRequest, Lambda.FunctionConfiguration>(
      where,
      lambdaService,
      "CreateFunction",
      {
        FunctionName: fn.name,
        Role: fn.role,
        MemorySize: fn.memory,
        Timeout: fn.timeout,
        ...lambdaEnvironment(fn.environment),
        ...code,
      },
    )
    return lambda.waitUntilSettled(where, fn.name)
  },

  /** Changes a function's settings, then waits until the update is done. */
  updateConfiguration: async (
    where: RegionParams,
    name: string,
    change: LambdaConfigurationChange,
  ) => {
    await sdkCall<Lambda.UpdateFunctionConfigurationRequest, Lambda.FunctionConfiguration>(
      where,
      lambdaService,
      "UpdateFunctionConfiguration",
      {
        FunctionName: name,
        Description: change.description,
        Role: change.role,
        MemorySize: change.memory,
        Timeout: change.timeout,
        ...(change.handler ? { Handler: change.handler } : {}),
        ...lambdaEnvironment(change.environment),
      },
    )
    return lambda.waitUntilSettled(where, name)
  },

  /** Replaces a function's code, then waits until the update is done. */
  updateCode: async (where: RegionParams, name: string, code: LambdaCode) => {
    // UpdateFunctionCode takes only the package; a new handler or runtime is a
    // configuration change, made once the code is in.
    const input =
      code.packageType === "Zip"
        ? { ZipFile: bytesToBase64(code.zipFile.buffer) }
        : { ImageUri: code.imageUri }
    await sdkCall<Lambda.UpdateFunctionCodeRequest, Lambda.FunctionConfiguration>(
      where,
      lambdaService,
      "UpdateFunctionCode",
      { FunctionName: name, ...input },
    )
    const settled = await lambda.waitUntilSettled(where, name)
    if (code.packageType !== "Zip") return settled
    if (settled.handler === code.handler && settled.runtime === code.runtime) return settled
    await sdkCall<Lambda.UpdateFunctionConfigurationRequest, Lambda.FunctionConfiguration>(
      where,
      lambdaService,
      "UpdateFunctionConfiguration",
      { FunctionName: name, Handler: code.handler, Runtime: code.runtime as Lambda.Runtime },
    )
    return lambda.waitUntilSettled(where, name)
  },

  /** Deletes a function, with its versions and aliases. */
  deleteFunction: (where: RegionParams, name: string) =>
    sdkCall<Lambda.DeleteFunctionRequest, Lambda.DeleteFunctionResponse>(
      where,
      lambdaService,
      "DeleteFunction",
      { FunctionName: name },
    ),

  /**
   * Invokes a function synchronously with an event (JSON text), and returns its
   * answer with the tail of its log. qualifier picks a version or alias.
   */
  invoke: async (
    where: RegionParams,
    name: string,
    event: string,
    qualifier?: string,
  ): Promise<LambdaInvocation> => {
    // Payload is a blob: it crosses as base64, both ways.
    const output = await sdkCall<Lambda.InvocationRequest, Lambda.InvocationResponse>(
      where,
      lambdaService,
      "Invoke",
      {
        FunctionName: name,
        InvocationType: "RequestResponse",
        LogType: "Tail",
        Payload: textToBase64(event),
        ...(qualifier ? { Qualifier: qualifier } : {}),
      },
    )
    return toLambdaInvocation(output)
  },

  /** Invokes a function asynchronously with an event (JSON text), as a schedule does: no answer. */
  invokeAsync: (where: RegionParams, name: string, event: string) =>
    sdkCall<Lambda.InvocationRequest, Lambda.InvocationResponse>(where, lambdaService, "Invoke", {
      FunctionName: name,
      InvocationType: "Event",
      Payload: textToBase64(event),
    }),

  /** Every version of a function, $LATEST first, following NextMarker. */
  listVersions: async (where: RegionParams, name: string): Promise<LambdaVersion[]> => {
    const versions: LambdaVersion[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<
        Lambda.ListVersionsByFunctionRequest,
        Lambda.ListVersionsByFunctionResponse
      >(where, lambdaService, "ListVersionsByFunction", {
        FunctionName: name,
        ...(marker ? { Marker: marker } : {}),
      })
      versions.push(...(output.Versions ?? []).map(toLambdaVersion))
      marker = output.NextMarker ?? undefined
    } while (marker)
    return versions
  },

  /** Publishes $LATEST's code and settings as a new, unchangeable version. */
  publishVersion: async (where: RegionParams, name: string, description: string) => {
    const output = await sdkCall<Lambda.PublishVersionRequest, Lambda.FunctionConfiguration>(
      where,
      lambdaService,
      "PublishVersion",
      { FunctionName: name, ...(description ? { Description: description } : {}) },
    )
    return output.Version ?? ""
  },

  /** Every alias of a function, following NextMarker. */
  listAliases: async (where: RegionParams, name: string): Promise<LambdaAlias[]> => {
    const aliases: LambdaAlias[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<Lambda.ListAliasesRequest, Lambda.ListAliasesResponse>(
        where,
        lambdaService,
        "ListAliases",
        { FunctionName: name, ...(marker ? { Marker: marker } : {}) },
      )
      aliases.push(...(output.Aliases ?? []).map(toLambdaAlias))
      marker = output.NextMarker ?? undefined
    } while (marker)
    return aliases.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates an alias that points at one version. */
  createAlias: (
    where: RegionParams,
    name: string,
    alias: { name: string; version: string; description: string },
  ) =>
    sdkCall<Lambda.CreateAliasRequest, Lambda.AliasConfiguration>(
      where,
      lambdaService,
      "CreateAlias",
      {
        FunctionName: name,
        Name: alias.name,
        FunctionVersion: alias.version,
        ...(alias.description ? { Description: alias.description } : {}),
      },
    ),

  deleteAlias: (where: RegionParams, name: string, alias: string) =>
    sdkCall<Lambda.DeleteAliasRequest, object>(where, lambdaService, "DeleteAlias", {
      FunctionName: name,
      Name: alias,
    }),

  /**
   * The event source mappings of a function (FunctionName) or of a queue or
   * stream (EventSourceArn), as Lambda returns them, following NextMarker.
   */
  mappings: async (
    where: RegionParams,
    of: { FunctionName: string } | { EventSourceArn: string },
  ): Promise<Jsonified<Lambda.EventSourceMappingConfiguration>[]> => {
    const mappings: Jsonified<Lambda.EventSourceMappingConfiguration>[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<
        Lambda.ListEventSourceMappingsRequest,
        Lambda.ListEventSourceMappingsResponse
      >(where, lambdaService, "ListEventSourceMappings", {
        ...of,
        ...(marker ? { Marker: marker } : {}),
      })
      mappings.push(...(output.EventSourceMappings ?? []))
      marker = output.NextMarker ?? undefined
    } while (marker)
    return mappings
  },

  /** The event source mappings that invoke a function. */
  listEventSourceMappings: async (
    where: RegionParams,
    name: string,
  ): Promise<LambdaEventSourceMapping[]> =>
    (await lambda.mappings(where, { FunctionName: name })).map(toLambdaEventSourceMapping),

  /** Makes an SQS queue (by URL) invoke a function with batches of up to batchSize messages. */
  createSqsMapping: async (
    where: RegionParams,
    name: string,
    queueUrl: string,
    batchSize: number,
  ) => {
    const queueArn = (await sqs.attributes(where, queueUrl)).QueueArn
    if (!queueArn) {
      throw new Error(`Couldn't find the ARN of queue ${queueUrl}`)
    }
    return sdkCall<Lambda.CreateEventSourceMappingRequest, Lambda.EventSourceMappingConfiguration>(
      where,
      lambdaService,
      "CreateEventSourceMapping",
      { FunctionName: name, EventSourceArn: queueArn, BatchSize: batchSize },
    )
  },

  /** Pauses (false) or resumes (true) an event source mapping. */
  setMappingEnabled: (where: RegionParams, uuid: string, enabled: boolean) =>
    sdkCall<Lambda.UpdateEventSourceMappingRequest, Lambda.EventSourceMappingConfiguration>(
      where,
      lambdaService,
      "UpdateEventSourceMapping",
      { UUID: uuid, Enabled: enabled },
    ),

  deleteMapping: (where: RegionParams, uuid: string) =>
    sdkCall<Lambda.DeleteEventSourceMappingRequest, Lambda.EventSourceMappingConfiguration>(
      where,
      lambdaService,
      "DeleteEventSourceMapping",
      { UUID: uuid },
    ),
}
