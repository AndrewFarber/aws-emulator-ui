// Active services (ontology rule 14): which services an event history makes
// active, the shipped catalog's event sources, and a real emulator's history.

import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import {
  activeServices,
  type HistoryEvent,
  servicesOf,
  succeeded,
  writeEvents,
} from "../src/calls/active.ts"
import type { EventSources } from "../src/catalog/store.ts"
import { CatalogStore } from "../src/catalog/store.ts"
import type { Call, CallResult } from "../src/protocol.ts"
import {
  type RealEmulator,
  skipWithoutEmulator,
  startRealEmulator,
} from "./fixtures/real-emulator.ts"

const sources: EventSources = new Map([
  ["sqs.amazonaws.com", [{ service: "sqs", operations: new Set(["CreateQueue", "DeleteQueue"]) }]],
  [
    "events.amazonaws.com",
    [
      { service: "eventbridge", operations: new Set(["PutRule", "CreateEventBus"]) },
      { service: "cloudwatchevents", operations: new Set(["PutRule"]) },
    ],
  ],
])

function event(source: string, name: string, time: string, errorCode?: string): HistoryEvent {
  const record = errorCode === undefined ? {} : { errorCode }
  return {
    EventSource: source,
    EventName: name,
    EventTime: time,
    CloudTrailEvent: JSON.stringify(record),
  }
}

describe("active services from an event history", () => {
  test("counts each service's successful calls, newest last call first", () => {
    const events = [
      event("sqs.amazonaws.com", "CreateQueue", "2026-12-23T10:00:00.000Z"),
      event("sqs.amazonaws.com", "DeleteQueue", "2026-12-23T10:05:00.000Z"),
      event("events.amazonaws.com", "CreateEventBus", "2026-12-23T10:01:00.000Z"),
    ]
    assert.deepEqual(activeServices(events, sources), [
      { service: "sqs", calls: 2, lastCall: "2026-12-23T10:05:00.000Z" },
      { service: "eventbridge", calls: 1, lastCall: "2026-12-23T10:01:00.000Z" },
    ])
  })

  test("skips failed calls", () => {
    const events = [event("sqs.amazonaws.com", "DeleteQueue", "t", "QueueDoesNotExist")]
    assert.equal(succeeded(events[0]), false)
    assert.deepEqual(activeServices(events, sources), [])
  })

  test("skips an event whose record can't be read", () => {
    const unreadable = { ...event("sqs.amazonaws.com", "CreateQueue", "t"), CloudTrailEvent: "{" }
    const missing = {
      ...event("sqs.amazonaws.com", "CreateQueue", "t"),
      CloudTrailEvent: undefined,
    }
    assert.equal(succeeded(unreadable), false)
    assert.deepEqual(activeServices([unreadable, missing], sources), [])
  })

  test("a shared event source names the services whose model has the operation", () => {
    const only = event("events.amazonaws.com", "CreateEventBus", "t")
    assert.deepEqual(servicesOf(only, sources), ["eventbridge"])
  })

  test("a shared event source names every service when all of them, or none, have it", () => {
    const both = event("events.amazonaws.com", "PutRule", "t")
    assert.deepEqual(servicesOf(both, sources), ["eventbridge", "cloudwatchevents"])
    const neither = event("events.amazonaws.com", "Unknown", "t")
    assert.deepEqual(servicesOf(neither, sources), ["eventbridge", "cloudwatchevents"])
  })

  test("an event source no model names makes no service active", () => {
    const events = [event("nothing.amazonaws.com", "CreateThing", "t")]
    assert.deepEqual(activeServices(events, sources), [])
  })
})

describe("reading the event history", () => {
  /** A caller whose LookupEvents answers each page from pages, by the token it was sent. */
  function pagedCaller(pages: Record<string, { events: string[]; next?: string }>) {
    const sent: (string | undefined)[] = []
    const caller = {
      call: async (call: Call): Promise<CallResult> => {
        const token = (call.input as { NextToken?: string }).NextToken
        sent.push(token)
        const page = pages[token ?? "first"]
        const events = page.events.map((name) => event("sqs.amazonaws.com", name, "t"))
        return { output: { Events: events, NextToken: page.next }, durationMs: 0 }
      },
    }
    return { caller, sent }
  }

  test("follows every page", async () => {
    const { caller, sent } = pagedCaller({
      first: { events: ["CreateQueue"], next: "a" },
      a: { events: ["DeleteQueue"] },
    })
    const events = await writeEvents(caller, "9297", "us-east-1")
    assert.deepEqual(
      events.map((e) => e.EventName),
      ["CreateQueue", "DeleteQueue"],
    )
    assert.deepEqual(sent, [undefined, "a"])
  })

  test("stops when the history repeats a page token", async () => {
    const { caller, sent } = pagedCaller({
      first: { events: ["CreateQueue"], next: "a" },
      a: { events: ["DeleteQueue"], next: "a" },
    })
    await writeEvents(caller, "9297", "us-east-1")
    assert.deepEqual(sent, [undefined, "a"])
  })
})

describe("the shipped catalog's event sources", () => {
  const store = new CatalogStore(fileURLToPath(new URL("../catalogs/", import.meta.url)))

  test("map CloudTrail's names to service IDs", async () => {
    const shipped = await store.sourcesOf(store.catalogFor(undefined))
    const ids = (source: string) => (shipped.get(source) ?? []).map((s) => s.service).sort()
    assert.deepEqual(ids("states.amazonaws.com"), ["sfn"])
    assert.deepEqual(ids("cognito-idp.amazonaws.com"), ["cognitoidentityprovider"])
    assert.deepEqual(ids("monitoring.amazonaws.com"), ["cloudwatch"])
    assert.deepEqual(ids("events.amazonaws.com"), [
      "cloudwatchevents",
      "eventbridge",
      "eventbridgev2",
    ])
  })

  test("fall back to the signing name when a model names no event source", async () => {
    const shipped = await store.sourcesOf(store.catalogFor(undefined))
    const ids = (source: string) => (shipped.get(source) ?? []).map((s) => s.service)
    assert.deepEqual(ids("scheduler.amazonaws.com"), ["scheduler"])
    assert.deepEqual(ids("cloudfront-keyvaluestore.amazonaws.com"), ["cloudfrontkeyvaluestore"])
  })
})

describe("a real emulator's active services", { skip: skipWithoutEmulator }, () => {
  let emulator: RealEmulator

  before(async () => {
    emulator = await startRealEmulator()
  })

  after(async () => {
    await emulator.stop()
  })

  test("are the services written to, not those only read or failed", async () => {
    const { caller, instance, store } = emulator
    const call = (service: string, operation: string, input?: unknown) =>
      caller.call({ instance: instance.id, region: "us-east-1", service, operation, input })
    assert.deepEqual(await writeEvents(caller, instance.id, "us-east-1"), [])

    await call("sqs", "CreateQueue", { QueueName: "active-test" })
    await call("ssm", "PutParameter", { Name: "/active-test", Value: "x", Type: "String" })
    await call("s3", "ListBuckets")
    await assert.rejects(call("dynamodb", "DeleteTable", { TableName: "nothing-here" }))

    const sources = await store.sourcesOf(store.catalogFor(instance.release))
    const active = activeServices(await writeEvents(caller, instance.id, "us-east-1"), sources)
    assert.deepEqual(active.map((a) => a.service).sort(), ["sqs", "ssm"])
  })
})
