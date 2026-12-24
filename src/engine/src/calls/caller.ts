// Sends a call: one operation to one instance, through a client built from the
// service's Smithy model (clients.ts). Only this module and transfers.ts send
// AWS calls.

import type { CatalogStore } from "../catalog/store.ts"
import { EngineError } from "../errors.ts"
import type { Instance, Registry } from "../instances/registry.ts"
import type { Call, CallResult, ServiceID } from "../protocol.ts"
import { clientFor, type ServiceClient } from "./clients.ts"
import { checkRegion } from "./regions.ts"
import { sdkServiceFor } from "./sdk-service.ts"
import { fromSdkOutput, streams, toSdkInput } from "./shapes.ts"

export class Caller {
  private readonly registry: Registry
  private readonly store: CatalogStore

  constructor(registry: Registry, store: CatalogStore) {
    this.registry = registry
    this.store = store
  }

  async call(call: Call): Promise<CallResult> {
    const region = checkRegion(call.region)
    const instance = this.registry.get(call.instance)
    const model = await this.store.service(this.store.catalogFor(instance.release), call.service)
    const operation = model.operations.find((o) => o.name === call.operation)
    if (!operation) {
      throw new EngineError("notFound", `${call.service} has no operation ${call.operation}`)
    }
    if (streams([operation.input, operation.output], model.shapes)) {
      throw new EngineError(
        "invalid",
        `${call.service} ${call.operation} streams: a JSON call can't carry it`,
      )
    }
    const input = toSdkInput(call.input, operation.input, model.shapes) as object
    const client = await this.client(instance, region, call.service)
    const started = Date.now()
    const output = await send(client, call.operation, input).catch((error: unknown) => {
      throw namingRelease(error, instance.release, call)
    })
    const metadata = output.$metadata as { requestId?: string } | undefined
    return {
      output: fromSdkOutput(output),
      requestId: metadata?.requestId,
      durationMs: Date.now() - started,
    }
  }

  /**
   * The service's client for the instance's current run, signing for region
   * (rule 16), built from the model in the instance's catalog.
   */
  async client(instance: Instance, region: string, service: ServiceID): Promise<ServiceClient> {
    checkRegion(region)
    const document = await this.store.document(this.store.catalogFor(instance.release), service)
    const connection = await instance.connection()
    return clientFor(connection, region, sdkServiceFor(document))
  }
}

/** Sends one operation, turning the SDK's errors into errors with kinds. */
export async function send(
  client: ServiceClient,
  operation: string,
  input: object,
): Promise<Record<string, unknown>> {
  try {
    return await client.send(operation, input)
  } catch (error) {
    throw toEngineError(error)
  }
}

/**
 * A 501 says which release doesn't implement the operation, since people may
 * run any release: "AWS Emulator 1.0.1325 doesn't implement s3 SelectObjectContent".
 */
function namingRelease(error: unknown, release: string | undefined, call: Call): unknown {
  if (!(error instanceof EngineError) || error.kind !== "unsupported") {
    return error
  }
  const emulator = release ? `AWS Emulator ${release}` : "This AWS Emulator"
  const message = `${emulator} doesn't implement ${call.service} ${call.operation}: ${error.message}`
  return new EngineError("unsupported", message, error.code)
}

/** The fields of an SDK error the engine reads. */
interface SdkError {
  name?: string
  message?: string
  Code?: string
  code?: string
  $metadata?: { httpStatusCode?: number }
}

/**
 * An SDK error as an error with a kind: a 501 is unsupported (the instance
 * doesn't implement it), a 404 not found, any other answer the instance's
 * own error with its code. No answer at all means the instance is unavailable;
 * anything else the SDK refused before sending is invalid input.
 */
export function toEngineError(error: unknown): EngineError {
  if (error instanceof EngineError) {
    return error
  }
  const sdk = (error ?? {}) as SdkError
  const status = sdk.$metadata?.httpStatusCode
  const message = sdk.message || sdk.name || String(error)
  if (status !== undefined) {
    const code = sdk.Code || (sdk.name && sdk.name !== "Error" ? sdk.name : undefined)
    if (status === 501) {
      return new EngineError("unsupported", message, code)
    }
    if (status === 404) {
      return new EngineError("notFound", message, code)
    }
    return new EngineError("instance", message, code)
  }
  if (
    /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|socket hang up|timed out/i.test(
      `${sdk.code} ${message}`,
    )
  ) {
    return new EngineError("unavailable", message)
  }
  return new EngineError("invalid", message)
}
