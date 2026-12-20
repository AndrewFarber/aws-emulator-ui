// Typed access to the engine, through the desktop app's bridge
// (window.slipwork). The engine's types come from its protocol (types.ts); the
// services' inputs and outputs come from the AWS SDK's own types (sdk.ts). This
// file holds the shared core; each service's calls are in <service>/client.ts.

import type { Envelope } from "./bridge"
import type { Jsonified } from "./sdk"
import type { ErrorData, ErrorKind, InstanceStatus, LogsResult, MethodName, Methods } from "./types"

/** A failed engine call, with its error kind and the instance's code. */
export class EngineError extends Error {
  readonly kind?: ErrorKind
  readonly code?: string

  constructor(error: ErrorData) {
    super(error.message)
    this.name = "EngineError"
    this.kind = error.kind
    this.code = error.code
  }
}

/** Unwraps an envelope: its result, or an EngineError. */
export function unwrap<T>(envelope: Envelope<T>): T {
  if (!envelope.ok) {
    throw new EngineError(envelope.error)
  }
  return envelope.result
}

export async function invoke<M extends MethodName>(
  method: M,
  params: Methods[M]["params"],
): Promise<Methods[M]["result"]> {
  return unwrap(await window.slipwork.invoke(method, params))
}

/**
 * Calls an operation with the AWS SDK's own input and output types, as they
 * cross in a call: the type-checker then holds the console to the service's
 * model (member names, required members, what comes back).
 */
export async function sdkCall<Input, Output>(
  instance: string,
  service: string,
  operation: string,
  input: Jsonified<Input>,
): Promise<Jsonified<Output>> {
  return call<Jsonified<Output>>(instance, service, operation, input as object)
}

/** Calls any operation on an instance and returns its output. */
export async function call<T>(
  instance: string,
  service: string,
  operation: string,
  input?: object,
) {
  const result = await invoke("call", { instance, service, operation, input })
  return result.output as T
}

export const engine = {
  hello: () => invoke("engine.hello", {}),
  listInstances: (): Promise<InstanceStatus[]> => invoke("instances.list", {}),
  startInstance: (port: number) => invoke("instances.start", { port }),
  stopInstance: (instance: string) => invoke("instances.stop", { instance }),
  forgetInstance: (instance: string) => invoke("instances.forget", { instance }),
  logs: (instance: string, after: number): Promise<LogsResult> =>
    invoke("instances.logs", { instance, after }),
  subscribeToLogs: (instance: string) =>
    invoke("subscribe", { topic: "instance.log", key: instance }),
  unsubscribeFromLogs: (instance: string) =>
    invoke("unsubscribe", { topic: "instance.log", key: instance }),
}

/** What instances' releases cover, and calls to any operation. */
export const services = {
  list: (instance: string) => invoke("services.list", { instance }),
  describe: (instance: string, service: string) =>
    invoke("services.describe", { instance, service }),
  shapes: (instance: string, service: string, ids: string[]) =>
    invoke("shapes.get", { instance, service, ids }),
  call: (instance: string, service: string, operation: string, input: unknown) =>
    invoke("call", { instance, service, operation, input }),
}

/** An IAM policy document, parsed from the JSON a service keeps it in. */
export type PolicyDocument = { Version?: string; Statement?: PolicyStatement | PolicyStatement[] }
export type PolicyStatement = { Sid?: string } & Record<string, unknown>

/** Text as base64 of its UTF-8 bytes, the way the engine takes a blob. */
export function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** A base64 blob as UTF-8 text, or undefined when its bytes aren't valid UTF-8. */
export function base64ToText(base64: string): string | undefined {
  const binary = atob(base64)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

/** Whether an error is the instance answering with this error code. */
export function hasCode(err: unknown, code: string): boolean {
  return err instanceof EngineError && err.code === code
}

/** The base64 of some bytes. */
export function bytesToBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  let binary = ""
  for (const byte of view) binary += String.fromCharCode(byte)
  return btoa(binary)
}
