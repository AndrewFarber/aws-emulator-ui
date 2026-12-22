// The items explorer's form as a Query or Scan input.

import assert from "node:assert/strict"
import { test } from "node:test"

import { buildSearch, type KeySchema, newSearch } from "../src/api/dynamodb/search.ts"

const keys: KeySchema = { partition: { name: "pk", type: "S" }, sort: { name: "total", type: "N" } }

test("a scan with no filters sends nothing but the index", () => {
  assert.deepEqual(buildSearch(newSearch, keys), { input: {} })
  assert.deepEqual(buildSearch({ ...newSearch, index: "byStatus" }, keys), {
    input: { IndexName: "byStatus" },
  })
})

test("a query names every attribute through a placeholder, reserved words included", () => {
  const built = buildSearch(
    {
      ...newSearch,
      mode: "query",
      partitionValue: "CUST#1",
      sortOperator: "between",
      sortValue: "10",
      sortValueTo: "40",
      descending: true,
    },
    keys,
  )
  assert.deepEqual(built.input, {
    KeyConditionExpression: "#n0 = :v0 AND #n1 BETWEEN :v1 AND :v2",
    ExpressionAttributeNames: { "#n0": "pk", "#n1": "total" },
    ExpressionAttributeValues: { ":v0": { S: "CUST#1" }, ":v1": { N: "10" }, ":v2": { N: "40" } },
    ScanIndexForward: false,
  })
})

test("begins_with and comparisons on the sort key", () => {
  const strings: KeySchema = { partition: keys.partition, sort: { name: "sk", type: "S" } }
  const prefix = { ...newSearch, mode: "query" as const, partitionValue: "a", sortValue: "ORDER#" }
  assert.equal(
    buildSearch({ ...prefix, sortOperator: "begins_with" }, strings).input?.KeyConditionExpression,
    "#n0 = :v0 AND begins_with(#n1, :v1)",
  )
  assert.equal(
    buildSearch({ ...prefix, sortOperator: ">=" }, strings).input?.KeyConditionExpression,
    "#n0 = :v0 AND #n1 >= :v1",
  )
})

test("a query without a sort value queries the partition alone", () => {
  const built = buildSearch({ ...newSearch, mode: "query", partitionValue: "a" }, keys)
  assert.equal(built.input?.KeyConditionExpression, "#n0 = :v0")
})

test("filters join with AND, typed as chosen; exists takes no value", () => {
  const built = buildSearch(
    {
      ...newSearch,
      filters: [
        { attribute: "status", operator: "=", type: "S", value: "open" },
        { attribute: "total", operator: ">", type: "N", value: "25" },
        { attribute: "paid", operator: "=", type: "BOOL", value: "true" },
        { attribute: "tags", operator: "contains", type: "S", value: "a" },
        { attribute: "note", operator: "not_exists", type: "S", value: "" },
      ],
    },
    keys,
  )
  assert.deepEqual(built.input, {
    FilterExpression:
      "#n0 = :v0 AND #n1 > :v1 AND #n2 = :v2 AND contains(#n3, :v3) AND attribute_not_exists(#n4)",
    ExpressionAttributeNames: {
      "#n0": "status",
      "#n1": "total",
      "#n2": "paid",
      "#n3": "tags",
      "#n4": "note",
    },
    ExpressionAttributeValues: {
      ":v0": { S: "open" },
      ":v1": { N: "25" },
      ":v2": { BOOL: true },
      ":v3": { S: "a" },
    },
  })
})

test("what can't be sent says why", () => {
  const query = { ...newSearch, mode: "query" as const }
  assert.equal(buildSearch(query, keys).problem, "Enter a pk value.")
  const numeric: KeySchema = { partition: { name: "id", type: "N" } }
  assert.equal(buildSearch({ ...query, partitionValue: "x" }, numeric).problem, "id is a number.")
  assert.equal(
    buildSearch({ ...query, partitionValue: "a", sortOperator: "between", sortValue: "1" }, keys)
      .problem,
    "Enter the upper bound too.",
  )
  assert.equal(
    buildSearch(
      { ...newSearch, filters: [{ attribute: " ", operator: "=", type: "S", value: "" }] },
      keys,
    ).problem,
    "Every filter needs an attribute name.",
  )
})
