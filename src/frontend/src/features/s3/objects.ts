// S3 objects in the console: their addresses, how to show one's start, their
// versions as rows, and bulk deletes in S3's batches. Plain functions, no React,
// so `just test-web` tests them under plain Node.

/** A key's segments, each percent-encoded once, as S3's paths and CopySource take them. */
export function encodeKey(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/")
}

/** CopyObject's CopySource for an object, or one version of it. */
export function copySource(bucket: string, key: string, versionId?: string): string {
  const source = `${bucket}/${encodeKey(key)}`
  return versionId ? `${source}?versionId=${encodeURIComponent(versionId)}` : source
}

/** The object's S3 URI, as the AWS CLI takes it. */
export function s3Uri(bucket: string, key: string): string {
  return `s3://${bucket}/${key}`
}

/** The object's URL on the instance, path-style; it answers only signed requests. */
export function objectUrl(endpoint: string, bucket: string, key: string): string {
  return `${endpoint.replace(/\/$/, "")}/${bucket}/${encodeKey(key)}`
}

/** The start of an object, as the engine reads it (`s3.read`). */
export type ObjectStart = {
  base64: string
  size: number
  truncated: boolean
  contentType?: string
}

/** How an object's start is shown. */
export type Preview =
  | { kind: "image"; src: string }
  | { kind: "json"; text: string }
  | { kind: "text"; text: string }
  | { kind: "binary"; hex: string }
  | { kind: "empty" }

/** Images an `<img>` shows from a data URL. */
const imageTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"])

/** At most this many bytes of a binary object are shown as hex. */
const hexBytes = 512

/**
 * How to show an object's start: an image (whole ones only), formatted JSON
 * (whole ones only), UTF-8 text, or else a hex dump of its first bytes.
 */
export function previewOf(start: ObjectStart, key: string): Preview {
  if (start.size === 0) return { kind: "empty" }
  const contentType = (start.contentType ?? "").split(";")[0].trim().toLowerCase()
  if (imageTypes.has(contentType) && !start.truncated) {
    return { kind: "image", src: `data:${contentType};base64,${start.base64}` }
  }
  const bytes = fromBase64(start.base64)
  const text = utf8(bytes, start.truncated)
  if (text === undefined) return { kind: "binary", hex: hexDump(bytes.subarray(0, hexBytes)) }
  const looksJson = contentType.endsWith("json") || key.toLowerCase().endsWith(".json")
  if (looksJson && !start.truncated) {
    try {
      return { kind: "json", text: JSON.stringify(JSON.parse(text), null, 2) }
    } catch {
      // Not valid JSON after all: show it as text.
    }
  }
  return { kind: "text", text }
}

function fromBase64(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

/**
 * The bytes as UTF-8, or undefined when they aren't. A cut-off start may end
 * inside a character, so up to 3 trailing bytes may be dropped then.
 */
function utf8(bytes: Uint8Array, truncated: boolean): string | undefined {
  const decoder = new TextDecoder("utf-8", { fatal: true })
  const drops = truncated ? [0, 1, 2, 3] : [0]
  for (const drop of drops) {
    try {
      return decoder.decode(bytes.subarray(0, bytes.length - drop))
    } catch {
      // Try again without one more trailing byte.
    }
  }
  return undefined
}

/** Lines of 16 bytes: the offset, then each byte in hex. */
function hexDump(bytes: Uint8Array): string {
  const lines: string[] = []
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const row = [...bytes.subarray(offset, offset + 16)]
    const hex = row.map((byte) => byte.toString(16).padStart(2, "0")).join(" ")
    lines.push(`${offset.toString(16).padStart(8, "0")}  ${hex}`)
  }
  return lines.join("\n")
}

/** One version of an object, or a delete marker, as ListObjectVersions lists them. */
export type VersionRow = {
  key: string
  versionId: string
  latest: boolean
  modified: string
  deleteMarker: boolean
  size?: number
}

type Listed = {
  Key?: string
  VersionId?: string
  IsLatest?: boolean
  LastModified?: string
  Size?: number
}

/** ListObjectVersions' versions and delete markers as one list: by key, newest first. */
export function versionRows(versions: Listed[], markers: Listed[]): VersionRow[] {
  const row = (item: Listed, deleteMarker: boolean): VersionRow => ({
    key: item.Key ?? "",
    versionId: item.VersionId ?? "null",
    latest: item.IsLatest ?? false,
    modified: item.LastModified ?? "",
    deleteMarker,
    size: deleteMarker ? undefined : item.Size,
  })
  return [...versions.map((v) => row(v, false)), ...markers.map((m) => row(m, true))].sort(
    (a, b) => a.key.localeCompare(b.key) || b.modified.localeCompare(a.modified),
  )
}

/** DeleteObjects takes at most this many keys at once. */
export const deleteBatch = 1000

/** The items in batches of at most size. */
export function batches<T>(items: T[], size: number = deleteBatch): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** Why a key can't name a new object, or undefined when it can. */
export function keyProblem(key: string): string | undefined {
  if (key === "") return "Enter a key."
  if (new TextEncoder().encode(key).length > 1024) return "Keys are at most 1024 bytes."
  return undefined
}

/** A key and its value: one of an object's tags or its user metadata. */
export type Pair = { key: string; value: string }

/** Why pairs can't be saved, or undefined when they can. */
export function pairsProblem(pairs: Pair[]): string | undefined {
  const keys = pairs.map((pair) => pair.key.trim())
  if (keys.some((key) => key === "")) return "Every key needs a name."
  if (new Set(keys).size !== keys.length) return "Keys must differ."
  return undefined
}

/** Pairs as a record, their keys trimmed: how S3 takes user metadata. */
export function pairsRecord(pairs: Pair[]): Record<string, string> {
  return Object.fromEntries(pairs.map((pair) => [pair.key.trim(), pair.value]))
}

/** Content types by a key's extension, for objects typed in the console. */
const typesByExtension: Record<string, string> = {
  json: "application/json",
  csv: "text/csv",
  html: "text/html",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
}

/** The content type a typed object gets from its key: by extension, else text/plain. */
export function contentTypeFor(key: string): string {
  const extension = key.toLowerCase().split("/").pop()?.split(".").slice(1).pop() ?? ""
  return typesByExtension[extension] ?? "text/plain"
}
