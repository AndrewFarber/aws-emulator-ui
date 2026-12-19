// SNS filter policies, checked against a published message (features/sns/filter-policy.ts).

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { filterOutcome, type PublishedAttribute } from "../src/features/sns/filter-policy.ts"

function attrs(entries: Record<string, [PublishedAttribute["type"], string]>) {
  return Object.fromEntries(
    Object.entries(entries).map(([name, [type, value]]) => [name, { type, value }]),
  )
}

const onAttributes = (policy: object, attributes: Record<string, PublishedAttribute>) =>
  filterOutcome(JSON.stringify(policy), "MessageAttributes", { body: "x", attributes })

const onBody = (policy: object, body: object | string) =>
  filterOutcome(JSON.stringify(policy), "MessageBody", {
    body: typeof body === "string" ? body : JSON.stringify(body),
    attributes: {},
  })

describe("filter policies on message attributes", () => {
  test("no policy lets everything through", () => {
    assert.deepEqual(filterOutcome(undefined, undefined, { body: "x", attributes: {} }), {
      kind: "match",
    })
    assert.equal(
      filterOutcome("  ", "MessageAttributes", { body: "x", attributes: {} }).kind,
      "match",
    )
  })

  test("exact strings, any of a list; every key must match", () => {
    const policy = { kind: ["paid", "refund"], region: ["eu"] }
    assert.equal(
      onAttributes(policy, attrs({ kind: ["String", "paid"], region: ["String", "eu"] })).kind,
      "match",
    )
    assert.deepEqual(
      onAttributes(policy, attrs({ kind: ["String", "paid"], region: ["String", "us"] })),
      {
        kind: "no-match",
        reason: 'region doesn\'t match ["eu"]',
      },
    )
  })

  test("a missing attribute fails, unless the policy asks that it not exist", () => {
    assert.equal(onAttributes({ kind: ["paid"] }, {}).kind, "no-match")
    assert.equal(onAttributes({ kind: [{ exists: false }] }, {}).kind, "match")
    assert.equal(
      onAttributes({ kind: [{ exists: true }] }, attrs({ kind: ["String", "x"] })).kind,
      "match",
    )
  })

  test("numeric ranges on Number attributes, as the probe's policy", () => {
    const policy = { kind: ["paid"], n: [{ numeric: [">", 5] }] }
    assert.equal(
      onAttributes(policy, attrs({ kind: ["String", "paid"], n: ["Number", "7"] })).kind,
      "match",
    )
    assert.equal(
      onAttributes(policy, attrs({ kind: ["String", "paid"], n: ["Number", "3"] })).kind,
      "no-match",
    )
    assert.equal(
      onAttributes({ n: [{ numeric: [">=", 1, "<", 10] }] }, attrs({ n: ["Number", "10"] })).kind,
      "no-match",
    )
    assert.equal(onAttributes({ n: [5] }, attrs({ n: ["Number", "5.0"] })).kind, "match")
  })

  test("prefix, suffix, equals-ignore-case and anything-but", () => {
    const a = attrs({ s: ["String", "order-PAID"] })
    assert.equal(onAttributes({ s: [{ prefix: "order-" }] }, a).kind, "match")
    assert.equal(onAttributes({ s: [{ suffix: "PAID" }] }, a).kind, "match")
    assert.equal(onAttributes({ s: [{ "equals-ignore-case": "ORDER-paid" }] }, a).kind, "match")
    assert.equal(onAttributes({ s: [{ "anything-but": ["order-PAID"] }] }, a).kind, "no-match")
    assert.equal(onAttributes({ s: [{ "anything-but": "other" }] }, a).kind, "match")
    assert.equal(onAttributes({ s: [{ "anything-but": { prefix: "order" } }] }, a).kind, "no-match")
  })

  test("a String.Array matches when any item does", () => {
    const a = attrs({ tags: ["String.Array", '["a","b"]'] })
    assert.equal(onAttributes({ tags: ["b"] }, a).kind, "match")
    assert.equal(onAttributes({ tags: ["c"] }, a).kind, "no-match")
  })

  test("$or takes any of its options", () => {
    const policy = { $or: [{ kind: ["paid"] }, { n: [{ numeric: [">", 100] }] }] }
    assert.equal(onAttributes(policy, attrs({ n: ["Number", "200"] })).kind, "match")
    assert.equal(onAttributes(policy, attrs({ kind: ["String", "x"] })).kind, "no-match")
  })

  test("an operator the console doesn't know is unknown, not a guess", () => {
    const outcome = onAttributes(
      { ip: [{ cidr: "10.0.0.0/24" }] },
      attrs({ ip: ["String", "10.0.0.1"] }),
    )
    assert.deepEqual(outcome, { kind: "unknown", reason: 'the console doesn\'t evaluate "cidr"' })
    assert.equal(
      filterOutcome("{nope", "MessageAttributes", { body: "", attributes: {} }).kind,
      "unknown",
    )
  })
})

describe("filter policies on the message body", () => {
  test("nested keys, as the probe's paid order", () => {
    const policy = { order: { status: ["paid"] } }
    assert.equal(onBody(policy, { order: { status: "paid", id: 1 } }).kind, "match")
    assert.equal(onBody(policy, { order: { status: "new", id: 2 } }).kind, "no-match")
    assert.deepEqual(onBody(policy, { other: 1 }), {
      kind: "no-match",
      reason: "order isn't in the message",
    })
  })

  test("numbers, booleans and arrays in the body", () => {
    assert.equal(onBody({ total: [{ numeric: [">", 10] }] }, { total: 12 }).kind, "match")
    assert.equal(onBody({ gift: [true] }, { gift: true }).kind, "match")
    assert.equal(onBody({ items: ["book"] }, { items: ["pen", "book"] }).kind, "match")
  })

  test("a body that isn't JSON doesn't match a body policy", () => {
    assert.deepEqual(onBody({ a: ["b"] }, "plain text"), {
      kind: "no-match",
      reason: "the message body isn't JSON",
    })
  })
})
