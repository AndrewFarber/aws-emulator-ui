// A stream's records for people: their data decoded (text, JSON, gzip as
// CloudWatch Logs subscriptions send it), and records from every shard merged
// in the order they arrived. Plain functions, no React, so `just test-web`
// tests them under plain Node.

/** A record as the console shows it; its arrival as ISO 8601. */
export type StreamRecord = {
  shardId: string
  sequenceNumber: string
  partitionKey: string
  arrived?: string
  /** Its data, as base64. */
  data: string
}

/** What a record's data holds, decoded. */
export type Decoded = {
  /** How many bytes it has, gzipped or not. */
  bytes: number
  /** Whether it was gzipped: it's shown decompressed. */
  gzipped: boolean
  /** Its text, when its bytes are UTF-8. */
  text?: string
  /** Its JSON, indented, when its text is JSON. */
  json?: string
}

/** Bytes from base64. */
export function base64Bytes(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

/** Whether bytes start with gzip's magic number. */
export function isGzip(bytes: Uint8Array): boolean {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
}

/** Text from bytes, or undefined when they aren't UTF-8. */
function utf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

/** Decompresses gzip with the platform's own DecompressionStream. */
async function gunzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** A record's data decoded: decompressed if gzipped, as text, and as JSON if it is. */
export async function decode(data: string): Promise<Decoded> {
  const raw = base64Bytes(data)
  let bytes = raw
  let gzipped = false
  if (isGzip(raw)) {
    try {
      bytes = await gunzip(raw)
      gzipped = true
    } catch {
      bytes = raw
    }
  }
  const text = utf8(bytes)
  let json: string | undefined
  if (text !== undefined) {
    try {
      json = JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      json = undefined
    }
  }
  return {
    bytes: raw.length,
    gzipped,
    ...(text !== undefined && { text }),
    ...(json !== undefined && { json }),
  }
}

/** A sequence number as a number to compare: they're up to 128 bits. */
function sequence(n: string): bigint {
  try {
    return BigInt(n)
  } catch {
    return 0n
  }
}

/** Orders records by arrival, then shard, then sequence number within one shard. */
export function byArrival(a: StreamRecord, b: StreamRecord): number {
  const at = (a.arrived ?? "").localeCompare(b.arrived ?? "")
  if (at !== 0) return at
  if (a.shardId !== b.shardId) return a.shardId.localeCompare(b.shardId)
  const sa = sequence(a.sequenceNumber)
  const sb = sequence(b.sequenceNumber)
  return sa < sb ? -1 : sa > sb ? 1 : 0
}

/**
 * Records already shown plus new ones, without repeats, in arrival order;
 * past the limit, the oldest go.
 */
export function mergeRecords(
  shown: StreamRecord[],
  incoming: StreamRecord[],
  limit: number,
): StreamRecord[] {
  const seen = new Set(shown.map((r) => `${r.shardId}/${r.sequenceNumber}`))
  const fresh = incoming.filter((r) => !seen.has(`${r.shardId}/${r.sequenceNumber}`))
  const all = [...shown, ...fresh].sort(byArrival)
  return all.length > limit ? all.slice(all.length - limit) : all
}

/** A shard, as ListShards lists it. */
export type Shard = {
  id: string
  parent?: string
  adjacentParent?: string
  /** Its hash key range, as decimal text. */
  startingHashKey: string
  endingHashKey: string
  startingSequence: string
  /** Set once the shard is closed (split or merged): it takes no more records. */
  endingSequence?: string
}

/** Whether a shard still takes records. */
export function shardOpen(shard: Shard): boolean {
  return shard.endingSequence === undefined
}

/** A share of the 128-bit hash key space, as a percentage for people: "50%". */
export function hashShare(shard: Shard): string {
  const span = sequence(shard.endingHashKey) - sequence(shard.startingHashKey) + 1n
  const whole = 2n ** 128n
  const tenths = Number((span * 1000n) / whole)
  return `${tenths / 10}%`
}

/** Where a read of every shard starts. */
export type StartingPosition = "TRIM_HORIZON" | "LATEST" | "AT_TIMESTAMP"

/** The data to send for text a person typed: its UTF-8 bytes as base64. */
export function textData(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** PutRecords' limits: 500 records and 5 MiB a call; a record's data up to 1 MiB. */
export const putRecordsLimit = 500

/** The partition keys for sending a record n times: the same key, or one per record. */
export function partitionKeys(key: string, n: number, spread: boolean): string[] {
  return Array.from({ length: n }, (_, i) => (spread ? `${key}-${i + 1}` : key))
}
