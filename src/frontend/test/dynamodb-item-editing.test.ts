// What saving an item in the DynamoDB console's editor does (item-editing.ts),
// and the table page's tab in the URL (table-tabs.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import type { KeySchema } from "../src/api/dynamodb/search.ts"
import { keyProblem, newItem, saveKind } from "../src/features/dynamodb/item-editing.ts"
import { tableSearch } from "../src/features/dynamodb/table-tabs.ts"

const keys: KeySchema = { partition: { name: "pk", type: "S" }, sort: { name: "n", type: "N" } }

test("a save creates, replaces the item it opened, or copies it when the key changed", () => {
  const opened = { pk: { S: "a" }, n: { N: "1" }, x: { S: "old" } }
  assert.equal(saveKind({ pk: { S: "a" }, n: { N: "1" } }, undefined, keys), "create")
  assert.equal(saveKind({ ...opened, x: { S: "new" } }, opened, keys), "replace")
  assert.equal(saveKind({ ...opened, n: { N: "2" } }, opened, keys), "copy")
})

test("an item needs its key attributes, typed as the table's key, not empty", () => {
  assert.equal(keyProblem({ pk: { S: "a" }, n: { N: "1" } }, keys), undefined)
  assert.equal(keyProblem({ pk: { S: "a" } }, keys), "The item needs its key attribute n.")
  assert.equal(
    keyProblem({ pk: { S: "a" }, n: { S: "1" } }, keys),
    "n is a number in this table's key.",
  )
  assert.equal(keyProblem({ pk: { S: "" }, n: { N: "1" } }, keys), "pk can't be empty.")
})

test("a new item starts from the key, typed", () => {
  assert.deepEqual(newItem(keys), { pk: { S: "" }, n: { N: "0" } })
})

test("a table page's search keeps a known tab other than Items, and an index", () => {
  assert.deepEqual(tableSearch({ tab: "settings", index: "byStatus" }), {
    tab: "settings",
    index: "byStatus",
  })
  assert.deepEqual(tableSearch({ tab: "items" }), {})
  assert.deepEqual(tableSearch({ tab: "nope", index: "" }), {})
})
