// A log group's events as the console follows and queries them (group-events.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  isPlatformLine,
  mergeEvents,
  queryTable,
  streamLabel,
} from "../src/features/cloudwatchlogs/group-events.ts"

const event = (id: string, timestamp: number, stream = "s") => ({
  id,
  stream,
  timestamp,
  message: id,
})

test("new events merge in time order, each once, keeping the newest", () => {
  const shown = [event("a", 1), event("c", 3)]
  assert.deepEqual(
    mergeEvents(shown, [event("b", 2), event("c", 3), event("d", 4)], 10).map((e) => e.id),
    ["a", "b", "c", "d"],
  )
  assert.deepEqual(
    mergeEvents(shown, [event("d", 4)], 2).map((e) => e.id),
    ["c", "d"],
  )
  assert.equal(mergeEvents(shown, [event("a", 1)], 10), shown)
})

test("stream labels: Lambda's version and hash's start, or the name's end", () => {
  assert.equal(streamLabel("2026/12/19/[$LATEST]0123456789abcdef"), "[$LATEST]012345")
  assert.equal(streamLabel("app"), "app")
  assert.equal(streamLabel("a-very-long-stream-name-for-an-app"), "…-stream-name-for-an-app")
})

test("Lambda's own lines are told apart from the function's", () => {
  assert.equal(isPlatformLine("START RequestId: 1 Version: $LATEST"), true)
  assert.equal(isPlatformLine("REPORT RequestId: 1 Duration: 2 ms"), true)
  assert.equal(isPlatformLine("STARTING the app"), false)
  assert.equal(isPlatformLine('{"level":"INFO"}'), false)
})

test("Insights results become columns and rows; @ptr is kept apart", () => {
  const table = queryTable([
    [
      { field: "@timestamp", value: "2026-12-19 11:00:00.000" },
      { field: "@message", value: "ERROR 404" },
      { field: "@ptr", value: "ptr-1" },
    ],
    [
      { field: "@timestamp", value: "2026-12-19 11:00:01.000" },
      { field: "level", value: "INFO" },
      { field: "@ptr", value: "ptr-2" },
    ],
  ])
  assert.deepEqual(table.columns, ["@timestamp", "@message", "level"])
  assert.deepEqual(table.rows[1], { "@timestamp": "2026-12-19 11:00:01.000", level: "INFO" })
  assert.deepEqual(table.pointers, ["ptr-1", "ptr-2"])
})

test("a row without @ptr keeps the next rows' pointers on their own rows", () => {
  const table = queryTable([
    [{ field: "count", value: "3" }],
    [
      { field: "count", value: "4" },
      { field: "@ptr", value: "ptr-2" },
    ],
  ])
  assert.deepEqual(table.pointers, ["", "ptr-2"])
})
