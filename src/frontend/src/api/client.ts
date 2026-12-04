// Typed access to the engine, through the desktop app's bridge
// (window.slipwork). Engine types are generated (types.ts); the S3 shapes
// below are the slices of S3's own outputs this UI reads.

import type { DownloadOutcome, Envelope, RpcErrorObject } from "./bridge"
import {
  type ErrorKind,
  type InstanceStatus,
  type LogsResult,
  type MethodName,
  type Methods,
  protocolVersion,
} from "./types"

/** A failed engine call, with the ontology's error kind and the instance's code. */
export class EngineError extends Error {
  readonly kind?: ErrorKind
  readonly code?: string

  constructor(error: RpcErrorObject) {
    super(error.message)
    this.name = "EngineError"
    this.kind = error.data?.kind
    this.code = error.data?.code
  }
}

/** Unwraps an envelope: its result, or an EngineError. */
function unwrap<T>(envelope: Envelope<T>): T {
  if (!envelope.ok) {
    throw new EngineError(envelope.error)
  }
  return envelope.result
}

async function invoke<M extends MethodName>(
  method: M,
  params: Methods[M]["params"],
): Promise<Methods[M]["result"]> {
  return unwrap(await window.slipwork.invoke(method, params))
}

/** Calls any operation on an instance and returns its output. */
async function call<T>(instance: string, service: string, operation: string, input?: object) {
  const result = await invoke("call", { instance, service, operation, input })
  return result.output as T
}

export const engine = {
  hello: () => invoke("engine.hello", { protocol: protocolVersion, client: "slipwork renderer" }),
  listInstances: async (): Promise<InstanceStatus[]> => (await invoke("instances.list", {})) ?? [],
  startInstance: (product: string, port: number) => invoke("instances.start", { product, port }),
  stopInstance: (instance: string) => invoke("instances.stop", { instance }),
  forgetInstance: (instance: string) => invoke("instances.forget", { instance }),
  logs: (instance: string, after: number): Promise<LogsResult> =>
    invoke("instances.logs", { instance, after }),
  subscribeToLogs: (instance: string) =>
    invoke("subscribe", { topic: "instance.log", key: instance }),
  unsubscribeFromLogs: (instance: string) =>
    invoke("unsubscribe", { topic: "instance.log", key: instance }),
}

export type Bucket = { name: string; created: string }

export type S3Object = { key: string; size: number; modified: string }

export type ObjectPage = {
  prefixes: string[]
  objects: S3Object[]
  nextToken?: string
}

// The parts of S3's outputs the UI reads, as the engine encodes them: member
// names as keys.
type ListBucketsOutput = { Buckets: { Name: string; CreationDate: string }[] | null }
type ListObjectsOutput = {
  CommonPrefixes: { Prefix: string }[] | null
  Contents: { Key: string; Size: number; LastModified: string }[] | null
  IsTruncated: boolean | null
  NextContinuationToken: string | null
}

export const s3 = {
  listBuckets: async (instance: string): Promise<Bucket[]> => {
    const output = await call<ListBucketsOutput>(instance, "s3", "ListBuckets")
    return (output.Buckets ?? []).map((b) => ({ name: b.Name, created: b.CreationDate }))
  },

  createBucket: (instance: string, bucket: string) =>
    call(instance, "s3", "CreateBucket", { Bucket: bucket }),

  deleteBucket: (instance: string, bucket: string) =>
    call(instance, "s3", "DeleteBucket", { Bucket: bucket }),

  listObjects: async (
    instance: string,
    bucket: string,
    prefix: string,
    token?: string,
  ): Promise<ObjectPage> => {
    const output = await call<ListObjectsOutput>(instance, "s3", "ListObjectsV2", {
      Bucket: bucket,
      Delimiter: "/",
      MaxKeys: 500,
      ...(prefix ? { Prefix: prefix } : {}),
      ...(token ? { ContinuationToken: token } : {}),
    })
    return {
      prefixes: (output.CommonPrefixes ?? []).map((p) => p.Prefix),
      objects: (output.Contents ?? []).map((o) => ({
        key: o.Key,
        size: o.Size,
        modified: o.LastModified,
      })),
      nextToken: output.IsTruncated ? (output.NextContinuationToken ?? undefined) : undefined,
    }
  },

  deleteObject: (instance: string, bucket: string, key: string) =>
    call(instance, "s3", "DeleteObject", { Bucket: bucket, Key: key }),

  upload: async (instance: string, bucket: string, key: string, file: File) =>
    unwrap(
      await window.slipwork.upload({
        instance,
        bucket,
        key,
        file,
        contentType: file.type || undefined,
      }),
    ),

  download: async (instance: string, bucket: string, key: string): Promise<DownloadOutcome> =>
    unwrap(
      await window.slipwork.download({
        instance,
        bucket,
        key,
        suggestedName: key.split("/").pop() || key,
      }),
    ),
}

/** What instances' releases cover, and calls to any operation. */
export const services = {
  list: (instance: string) => invoke("services.list", { instance }),
  describe: (instance: string, service: string) =>
    invoke("services.describe", { instance, service }),
  schemas: async (instance: string, service: string, ids: string[]) =>
    (await invoke("schemas.get", { instance, service, ids })) ?? [],
  call: (instance: string, service: string, operation: string, input: unknown) =>
    invoke("call", { instance, service, operation, input }),
}
