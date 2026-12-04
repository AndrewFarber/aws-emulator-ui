// Typed access to the slipwork JSON API (internal/api). Keep these
// types in step with the Go structs there.

export type ProcessState = "stopped" | "starting" | "running" | "stopping" | "exited"

/** The emulator slipwork ui started, if any (Go: emulator.ProcessStatus). */
export type ManagedEmulator = {
  state: ProcessState
  pid?: number
  started?: string
  error?: string
}

export type Status = {
  emulator: {
    port: number
    runDir: string
    endpoint?: string
    region?: string
    healthy: boolean
    error?: string
    /** slipwork ui can start and stop an emulator itself. */
    canStart: boolean
    managed: ManagedEmulator
  }
}

export type LogLine = { seq: number; text: string }

export type Bucket = { name: string; created: string }

export type S3Object = { key: string; size: number; modified: string }

export type ObjectPage = {
  prefixes: string[]
  objects: S3Object[]
  nextToken?: string
}

/** An error response from the API, with the AWS error code when there is one. */
export class ApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init)
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`
    let code: string | undefined
    try {
      const body = (await res.json()) as { error?: string; code?: string }
      message = body.error ?? message
      code = body.code
    } catch {
      // Not JSON (a proxy error, say): keep the status line.
    }
    throw new ApiError(res.status, message, code)
  }
  if (res.status === 204) {
    return undefined as T
  }
  return (await res.json()) as T
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
})

const bucketPath = (bucket: string) => `/s3/buckets/${encodeURIComponent(bucket)}`

const objectPath = (bucket: string, key: string) =>
  `${bucketPath(bucket)}/object?${new URLSearchParams({ key })}`

export const api = {
  status: () => request<Status>("/status"),

  emulator: {
    start: () => request<ManagedEmulator>("/emulator/start", { method: "POST" }),
    stop: () => request<ManagedEmulator>("/emulator/stop", { method: "POST" }),
    /** Server-sent events, one LogLine per message. */
    logsUrl: "/api/emulator/logs",
  },

  s3: {
    listBuckets: () => request<Bucket[]>("/s3/buckets"),
    createBucket: (name: string) => request<Bucket>("/s3/buckets", json("POST", { name })),
    deleteBucket: (bucket: string) => request<void>(bucketPath(bucket), { method: "DELETE" }),
    listObjects: (bucket: string, prefix: string, token?: string) => {
      const q = new URLSearchParams({ prefix })
      if (token) q.set("token", token)
      return request<ObjectPage>(`${bucketPath(bucket)}/objects?${q}`)
    },
    putObject: (bucket: string, key: string, file: File) =>
      request<void>(objectPath(bucket, key), {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      }),
    deleteObject: (bucket: string, key: string) =>
      request<void>(objectPath(bucket, key), { method: "DELETE" }),
    /** A URL that downloads the object (the server sends it as an attachment). */
    downloadUrl: (bucket: string, key: string) => `/api${objectPath(bucket, key)}`,
  },
}
