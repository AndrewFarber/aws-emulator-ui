// S3 bodies, which a JSON call can't carry: uploads a local file and downloads
// an object to one (the paths come only from files the person chose in the
// desktop app: mainOnly methods), reads an object's start to show it, and puts
// typed text as an object.

import { createReadStream, createWriteStream } from "node:fs"
import { mkdtemp, rename, rm, stat } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import type { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"

import { EngineError } from "../errors.ts"
import type {
  DownloadParams,
  ObjectStart,
  PutTextParams,
  ReadObjectParams,
  UploadParams,
} from "../protocol.ts"
import { send } from "./caller.ts"
import type { ServiceClient } from "./clients.ts"

/** S3's limit for one PUT: 5 GiB. */
const maxUpload = 5 * 1024 ** 3

/** Sends the local file to S3 as one object. client is S3's. */
export async function upload(client: ServiceClient, params: UploadParams): Promise<void> {
  const info = await stat(params.path).catch(() => {
    throw new EngineError("invalid", `can't read ${params.path}`)
  })
  if (!info.isFile()) {
    throw new EngineError("invalid", `${params.path} is not a regular file`)
  }
  if (info.size > maxUpload) {
    throw new EngineError(
      "invalid",
      `${params.path} is ${info.size} bytes, over S3's 5 GiB limit for one upload`,
    )
  }
  await send(client, "PutObject", {
    Bucket: params.bucket,
    Key: params.key,
    Body: createReadStream(params.path),
    ContentLength: info.size,
    ContentType: params.contentType || undefined,
  })
}

/**
 * Saves one object to the local file and returns its size. It writes into a
 * temporary folder next to the target and renames when complete, so a failed
 * download never leaves a partial file at the target. client is S3's.
 */
export async function download(client: ServiceClient, params: DownloadParams): Promise<number> {
  const output = await send(client, "GetObject", { Bucket: params.bucket, Key: params.key })
  const folder = await mkdtemp(join(dirname(params.path), ".aws-emulator-ui-download-"))
  const temporary = join(folder, basename(params.path))
  try {
    await pipeline(output.Body as Readable, createWriteStream(temporary))
    const { size } = await stat(temporary)
    await rename(temporary, params.path)
    return size
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** The most `readObject` reads, and what it reads when not told. */
const maxRead = 1024 ** 2
const defaultRead = 256 * 1024

/** The most `putText` puts: a typed object, not a file. */
const maxText = 10 * 1024 ** 2

/**
 * The start of one object (or one version), for showing it: at most maxBytes,
 * with its whole size and content type. client is S3's.
 */
export async function readObject(
  client: ServiceClient,
  params: ReadObjectParams,
): Promise<ObjectStart> {
  const maxBytes = params.maxBytes ?? defaultRead
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > maxRead) {
    throw new EngineError("invalid", `maxBytes must be a whole number from 1 to ${maxRead}`)
  }
  const object = { Bucket: params.bucket, Key: params.key, VersionId: params.versionId }
  const head = await send(client, "HeadObject", object)
  const size = Number(head.ContentLength ?? 0)
  const contentType = head.ContentType as string | undefined
  // A range of an empty object is unsatisfiable (416), so there is nothing to get.
  if (size === 0) {
    return { base64: "", size, truncated: false, contentType }
  }
  const output = await send(client, "GetObject", { ...object, Range: `bytes=0-${maxBytes - 1}` })
  const body = output.Body as { transformToByteArray(): Promise<Uint8Array> }
  const bytes = await body.transformToByteArray()
  return {
    base64: Buffer.from(bytes).toString("base64"),
    size,
    truncated: bytes.length < size,
    contentType,
  }
}

/** Puts typed text as one object's whole body. client is S3's. */
export async function putText(client: ServiceClient, params: PutTextParams): Promise<void> {
  const body = Buffer.from(params.text, "utf8")
  if (body.length > maxText) {
    throw new EngineError("invalid", `the text is ${body.length} bytes, over ${maxText}`)
  }
  await send(client, "PutObject", {
    Bucket: params.bucket,
    Key: params.key,
    Body: body,
    ContentLength: body.length,
    ContentType: params.contentType || undefined,
  })
}
