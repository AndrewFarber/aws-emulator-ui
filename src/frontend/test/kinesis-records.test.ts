// A Kinesis stream's records decoded and merged, its shards, and its outputs
// in the shapes the console works with.

import assert from "node:assert/strict"
import { test } from "node:test"
import { gzipSync } from "node:zlib"

import { retentionLabel, stream, streamTrigger } from "../src/api/kinesis/map.ts"
import {
  decode,
  hashShare,
  mergeRecords,
  partitionKeys,
  type StreamRecord,
  textData,
} from "../src/api/kinesis/records.ts"
import { streamSearch } from "../src/features/kinesis/stream-tabs.ts"

const base64 = (bytes: Uint8Array | string) => Buffer.from(bytes).toString("base64")

test("data decodes as text, as JSON when it is, and gzip decompressed", async () => {
  assert.deepEqual(await decode(base64("hello")), { bytes: 5, gzipped: false, text: "hello" })
  const json = await decode(base64('{"event":"click"}'))
  assert.equal(json.json, '{\n  "event": "click"\n}')
  const logs = '{"messageType":"DATA_MESSAGE","logEvents":[{"message":"hi"}]}'
  const zipped = gzipSync(logs)
  const unzipped = await decode(base64(zipped))
  assert.equal(unzipped.gzipped, true)
  assert.equal(unzipped.text, logs)
  assert.equal(unzipped.bytes, zipped.length)
})

test("bytes that aren't UTF-8 have no text", async () => {
  const binary = await decode(base64(new Uint8Array([0xff, 0xfe, 0x00])))
  assert.equal(binary.text, undefined)
  assert.equal(binary.bytes, 3)
})

test("typed text is sent as its UTF-8 bytes", () => {
  assert.equal(textData("héllo"), base64("héllo"))
})

const record = (shardId: string, sequenceNumber: string, arrived: string): StreamRecord => ({
  shardId,
  sequenceNumber,
  partitionKey: "k",
  arrived,
  data: "",
})

test("records from every shard merge by arrival, then sequence, without repeats", () => {
  const a1 = record(
    "shardId-000000000000",
    "49100000000000000000000000000000000001",
    "2026-12-19T15:59:28.100Z",
  )
  const a2 = record(
    "shardId-000000000000",
    "49100000000000000000000000000000000002",
    "2026-12-19T15:59:28.100Z",
  )
  const b1 = record(
    "shardId-000000000001",
    "49100000000000000000000000000000000003",
    "2026-12-19T15:59:28.050Z",
  )
  assert.deepEqual(mergeRecords([a2], [a1, b1, a2], 10), [b1, a1, a2])
  // Past the limit, the oldest go.
  assert.deepEqual(mergeRecords([b1, a1], [a2], 2), [a1, a2])
})

test("a shard's share of the hash key space, as people read it", () => {
  const half = {
    id: "shardId-000000000000",
    startingHashKey: "0",
    endingHashKey: "170141183460469231731687303715884105727",
    startingSequence: "",
  }
  assert.equal(hashShare(half), "50%")
  assert.equal(
    hashShare({ ...half, endingHashKey: "85070591730234615865843651857942052863" }),
    "25%",
  )
})

test("sending n times uses one key, or one key per record", () => {
  assert.deepEqual(partitionKeys("user", 3, false), ["user", "user", "user"])
  assert.deepEqual(partitionKeys("user", 3, true), ["user-1", "user-2", "user-3"])
})

test("a stream's summary reads its mode, counts and encryption", () => {
  const s = stream({
    StreamName: "clicks",
    StreamARN: "arn:aws:kinesis:us-east-1:000000000000:stream/clicks",
    StreamStatus: "ACTIVE",
    StreamModeDetails: { StreamMode: "ON_DEMAND" },
    OpenShardCount: 4,
    RetentionPeriodHours: 48,
    EncryptionType: "KMS",
    KeyId: "alias/aws/kinesis",
    StreamCreationTimestamp: "2026-12-19T15:59:22.585Z",
    EnhancedMonitoring: [],
  })
  assert.equal(s.onDemand, true)
  assert.equal(s.openShards, 4)
  assert.equal(s.encrypted, true)
  assert.equal(retentionLabel(s.retentionHours ?? 0), "2 days")
  assert.equal(retentionLabel(24), "24 hours")
})

test("a Lambda reading the stream is named from its function's ARN", () => {
  const t = streamTrigger({
    UUID: "u-1",
    FunctionArn: "arn:aws:lambda:us-east-1:000000000000:function:consume",
    State: "Enabled",
    StartingPosition: "LATEST",
    BatchSize: 100,
  })
  assert.deepEqual(t, {
    uuid: "u-1",
    functionName: "consume",
    state: "Enabled",
    startingPosition: "LATEST",
    batchSize: 100,
  })
})

test("a stream page's tab is kept in its search, the data viewer left out", () => {
  assert.deepEqual(streamSearch({ tab: "shards" }), { tab: "shards" })
  assert.deepEqual(streamSearch({ tab: "data" }), {})
  assert.deepEqual(streamSearch({ tab: "nope" }), {})
})
