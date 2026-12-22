// EventBridge Scheduler's expressions: read, refused, described, and their next runs.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  describe,
  nextRuns,
  parseExpression,
  zonedInstant,
} from "../src/api/scheduler/expressions.ts"

const iso = (ms: number) => new Date(ms).toISOString()
const at = (text: string) => Date.parse(text)
const read = (text: string) => {
  const e = parseExpression(text)
  if (typeof e === "string") throw new Error(e)
  return e
}

test("a rate runs from its creation, every period", () => {
  const created = at("2026-12-20T03:48:31Z")
  const runs = nextRuns(
    read("rate(1 minute)"),
    at("2026-12-20T03:50:00Z"),
    { timeZone: "UTC", created },
    3,
  )
  assert.deepEqual(runs.map(iso), [
    "2026-12-20T03:50:31.000Z",
    "2026-12-20T03:51:31.000Z",
    "2026-12-20T03:52:31.000Z",
  ])
  assert.equal(read("rate(5 hours)").kind, "rate")
})

test("a cron runs on its minutes in its own time zone", () => {
  // 02:30 every day in Berlin is 01:30 UTC in winter.
  const runs = nextRuns(
    read("cron(30 2 * * ? *)"),
    at("2026-12-20T12:00:00Z"),
    { timeZone: "Europe/Berlin" },
    2,
  )
  assert.deepEqual(runs.map(iso), ["2026-12-21T01:30:00.000Z", "2026-12-22T01:30:00.000Z"])
})

test("weekdays, the last day, the third Friday, nearest weekday", () => {
  const from = at("2026-12-01T00:00:00Z")
  const utc = { timeZone: "UTC" }
  // December 2026: the 1st is a Tuesday.
  assert.deepEqual(nextRuns(read("cron(0 9 ? * MON-FRI *)"), from, utc, 3).map(iso), [
    "2026-12-01T09:00:00.000Z",
    "2026-12-02T09:00:00.000Z",
    "2026-12-03T09:00:00.000Z",
  ])
  assert.deepEqual(nextRuns(read("cron(0 0 L * ? *)"), from, utc, 1).map(iso), [
    "2026-12-31T00:00:00.000Z",
  ])
  assert.deepEqual(nextRuns(read("cron(0 0 ? * 6#3 *)"), from, utc, 1).map(iso), [
    "2026-12-18T00:00:00.000Z",
  ])
  assert.deepEqual(nextRuns(read("cron(0 0 ? * 6L *)"), from, utc, 1).map(iso), [
    "2026-12-25T00:00:00.000Z",
  ])
  // The 5th is a Saturday: its nearest weekday is Friday the 4th.
  assert.deepEqual(nextRuns(read("cron(0 0 5W * ? *)"), from, utc, 1).map(iso), [
    "2026-12-04T00:00:00.000Z",
  ])
  assert.deepEqual(nextRuns(read("cron(*/15 * * * ? *)"), from, utc, 3).map(iso), [
    "2026-12-01T00:15:00.000Z",
    "2026-12-01T00:30:00.000Z",
    "2026-12-01T00:45:00.000Z",
  ])
})

test("a skipped hour is skipped; a repeated one runs once, at its second time", () => {
  // New York: 2027-03-14 02:30 doesn't exist; 2027-11-07 01:30 happens twice.
  assert.equal(
    zonedInstant(
      { year: 2027, month: 3, day: 14, hour: 2, minute: 30, second: 0 },
      "America/New_York",
    ),
    undefined,
  )
  const repeated = zonedInstant(
    { year: 2027, month: 11, day: 7, hour: 1, minute: 30, second: 0 },
    "America/New_York",
  )
  assert.equal(iso(repeated ?? 0), "2027-11-07T06:30:00.000Z")
  const runs = nextRuns(
    read("cron(30 2 * * ? *)"),
    at("2027-03-13T12:00:00Z"),
    { timeZone: "America/New_York" },
    2,
  )
  assert.deepEqual(runs.map(iso), ["2027-03-15T06:30:00.000Z", "2027-03-16T06:30:00.000Z"])
})

test("a one-time schedule runs once, if it's still ahead; start and end bound the rest", () => {
  const once = read("at(2026-12-24T18:00:00)")
  assert.deepEqual(nextRuns(once, at("2026-12-20T00:00:00Z"), { timeZone: "UTC" }, 5).map(iso), [
    "2026-12-24T18:00:00.000Z",
  ])
  assert.deepEqual(nextRuns(once, at("2026-12-25T00:00:00Z"), { timeZone: "UTC" }, 5), [])
  const daily = read("cron(0 12 * * ? *)")
  const frame = {
    timeZone: "UTC",
    start: at("2026-12-22T00:00:00Z"),
    end: at("2026-12-23T23:00:00Z"),
  }
  assert.deepEqual(nextRuns(daily, at("2026-12-20T00:00:00Z"), frame, 5).map(iso), [
    "2026-12-22T12:00:00.000Z",
    "2026-12-23T12:00:00.000Z",
  ])
})

test("expressions Scheduler would refuse say why", () => {
  assert.match(parseExpression("cron(0 12 * * *)") as string, /five, as crontab/)
  assert.match(parseExpression("cron(0 12 * * * *)") as string, /must be \?/)
  assert.match(parseExpression("cron(0 25 * * ? *)") as string, /hours field has 25/)
  assert.match(parseExpression("rate(0 minutes)") as string, /at least 1/)
  assert.match(parseExpression("at(2026-02-30T00:00:00)") as string, /doesn't exist/)
  assert.match(parseExpression("every day") as string, /^An expression is/)
})

test("expressions read in words", () => {
  assert.equal(describe(read("rate(1 minute)")), "every minute")
  assert.equal(describe(read("rate(5 minutes)")), "every 5 minutes")
  assert.equal(describe(read("cron(0 2 ? * MON-FRI *)")), "at 02:00, on MON-FRI")
  assert.equal(describe(read("cron(*/15 * * * ? *)")), "every 15 minutes, every hour, every day")
  assert.equal(describe(read("at(2026-12-24T18:00:00)")), "once, on 2026-12-24 at 18:00:00")
})
