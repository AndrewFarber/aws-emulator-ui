// DynamoDB JSON and plain JSON, both ways, for the items explorer.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  cellText,
  expired,
  type Item,
  itemColumns,
  itemFromPlain,
  itemJson,
  itemKey,
  itemPlainSafe,
  keyId,
  parseItem,
  plainItem,
} from "../src/api/dynamodb/attribute-values.ts"

const order: Item = {
  pk: { S: "CUST#1" },
  sk: { S: "ORDER#001" },
  total: { N: "42.5" },
  paid: { BOOL: false },
  note: { NULL: true },
  lines: { L: [{ M: { sku: { S: "X1" }, n: { N: "2" } } }] },
}

test("an item without sets, blobs or rounded numbers goes to plain JSON and back unchanged", () => {
  assert.equal(itemPlainSafe(order), true)
  const plain = plainItem(order)
  assert.deepEqual(plain, {
    pk: "CUST#1",
    sk: "ORDER#001",
    total: 42.5,
    paid: false,
    note: null,
    lines: [{ sku: "X1", n: 2 }],
  })
  assert.deepEqual(itemFromPlain(plain), order)
})

test("sets, blobs and numbers a JavaScript number would round aren't plain-safe", () => {
  assert.equal(itemPlainSafe({ tags: { SS: ["a"] } }), false)
  assert.equal(itemPlainSafe({ blob: { B: "aGVsbG8=" } }), false)
  assert.equal(itemPlainSafe({ price: { N: "1.10" } }), false)
  assert.equal(itemPlainSafe({ id: { N: "9007199254740993" } }), false)
  assert.equal(itemPlainSafe({ deep: { L: [{ M: { x: { NS: ["1"] } } }] } }), false)
  // Shown anyway, the number as its exact text.
  assert.deepEqual(plainItem({ id: { N: "9007199254740993" } }), { id: "9007199254740993" })
})

test("an editor's JSON reads back in either format", () => {
  assert.deepEqual(parseItem(itemJson(order, "plain"), "plain"), { item: order })
  assert.deepEqual(parseItem(itemJson(order, "dynamodb"), "dynamodb"), { item: order })
})

test("DynamoDB JSON with a wrong type says which attribute and why", () => {
  assert.match(parseItem('{"a": "x"}', "dynamodb").problem ?? "", /^a: each value is an object/)
  assert.match(parseItem('{"a": {"N": "abc"}}', "dynamodb").problem ?? "", /^a: N takes a number/)
  assert.match(parseItem('{"a": {"S": "x", "N": "1"}}', "dynamodb").problem ?? "", /one type/)
  assert.match(parseItem('{"a": {"SS": []}}', "dynamodb").problem ?? "", /non-empty/)
  assert.match(
    parseItem('{"a": {"M": {"b": {"BOOL": "yes"}}}}', "dynamodb").problem ?? "",
    /BOOL takes true or false/,
  )
  assert.match(parseItem("[1]", "plain").problem ?? "", /JSON object/)
  assert.match(parseItem("{", "plain").problem ?? "", /^Not JSON/)
})

test("a cell shows text as is, sets in braces, blobs by size, the rest as JSON, cut at 80", () => {
  assert.equal(cellText({ S: "Ann" }), "Ann")
  assert.equal(cellText({ N: "1.10" }), "1.10")
  assert.equal(cellText({ SS: ["a", "b"] }), "{a, b}")
  assert.equal(cellText({ B: "aGVsbG8=" }), "binary, 5 bytes")
  assert.equal(cellText({ M: { city: { S: "Oslo" } } }), '{"city":"Oslo"}')
  assert.equal(cellText({ S: "x".repeat(100) }).length, 80)
})

test("columns are the key first, then every other attribute by name", () => {
  const items: Item[] = [
    { pk: { S: "1" }, zeta: { S: "" } },
    { pk: { S: "2" }, alpha: { N: "1" } },
  ]
  assert.deepEqual(itemColumns(items, ["pk"]), ["pk", "alpha", "zeta"])
})

test("an item's key holds only its key attributes, and equal keys have one ID", () => {
  assert.deepEqual(itemKey(order, ["pk", "sk"]), { pk: { S: "CUST#1" }, sk: { S: "ORDER#001" } })
  assert.equal(keyId({ sk: { S: "b" }, pk: { S: "a" } }), keyId({ pk: { S: "a" }, sk: { S: "b" } }))
})

test("an item has expired when its TTL attribute is epoch seconds before now", () => {
  assert.equal(expired({ ttl: { N: "100" } }, "ttl", 200), true)
  assert.equal(expired({ ttl: { N: "300" } }, "ttl", 200), false)
  assert.equal(expired({ ttl: { S: "100" } }, "ttl", 200), false)
  assert.equal(expired({ ttl: { N: "100" } }, undefined, 200), false)
})
