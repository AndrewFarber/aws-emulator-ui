// A CloudTrail trail's log files in the console: their day folders, and a
// file's records, gzip or not.

import assert from "node:assert/strict"
import { test } from "node:test"
import { gzipSync } from "node:zlib"

import {
  base64ToBytes,
  dayOfFolder,
  fileName,
  folderOf,
  groupDays,
  logFileRecords,
  logFileText,
} from "../src/features/cloudtrail/log-files.ts"

const east = "audit/AWSLogs/000000000000/CloudTrail/us-east-1/"
const west = "audit/AWSLogs/000000000000/CloudTrail/us-west-2/"

test("a day folder's day comes from its last three parts", () => {
  assert.equal(dayOfFolder(`${east}2026/12/18/`), "2026-12-18")
  assert.equal(dayOfFolder(`${east}2026/12/`), undefined)
  assert.equal(dayOfFolder(`${east}2026/12/18`), undefined)
})

test("day folders group by day across regions, newest day first", () => {
  assert.deepEqual(
    groupDays([`${west}2026/12/18/`, `${east}2026/12/17/`, `${east}2026/12/18/`, "elsewhere/"]),
    [
      { day: "2026-12-18", folders: [`${east}2026/12/18/`, `${west}2026/12/18/`] },
      { day: "2026-12-17", folders: [`${east}2026/12/17/`] },
    ],
  )
  assert.deepEqual(groupDays([]), [])
})

test("a key's file name and folder", () => {
  const key = `${east}2026/12/18/000000000000_CloudTrail_us-east-1_20261218T1005Z_abc.json.gz`
  assert.equal(fileName(key), "000000000000_CloudTrail_us-east-1_20261218T1005Z_abc.json.gz")
  assert.equal(folderOf(key), `${east}2026/12/18/`)
  assert.equal(fileName("top.json"), "top.json")
  assert.equal(folderOf("top.json"), "")
})

const records = [{ eventName: "PutObject" }, { eventName: "GetObject" }]
const contents = JSON.stringify({ Records: records })

test("a gzip log file is unzipped, as CloudTrail writes them", async () => {
  const zipped = new Uint8Array(gzipSync(contents))
  assert.equal(await logFileText(zipped), contents)
})

test("a log file that isn't gzip is read as it is", async () => {
  assert.equal(await logFileText(new TextEncoder().encode(contents)), contents)
})

test("base64 from the engine becomes the file's bytes", async () => {
  const base64 = gzipSync(contents).toString("base64")
  assert.equal(await logFileText(base64ToBytes(base64)), contents)
})

test("a log file's records come from its Records list", () => {
  assert.deepEqual(logFileRecords(contents), records)
  assert.deepEqual(logFileRecords('{"Records": []}'), [])
  assert.throws(() => logFileRecords('{"records": []}'), /no "Records" list/)
  assert.throws(() => logFileRecords("null"), /no "Records" list/)
  assert.throws(() => logFileRecords("not json"), SyntaxError)
})
