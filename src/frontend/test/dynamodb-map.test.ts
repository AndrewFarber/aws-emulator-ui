// DynamoDB's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import { keyLabel, table, tableChanging, tagChanges, timeToLive } from "../src/api/dynamodb/map.ts"

const described = {
  TableName: "orders",
  TableArn: "arn:aws:dynamodb:us-east-1:000000000000:table/orders",
  TableStatus: "ACTIVE" as const,
  AttributeDefinitions: [
    { AttributeName: "pk", AttributeType: "S" as const },
    { AttributeName: "sk", AttributeType: "S" as const },
    { AttributeName: "total", AttributeType: "N" as const },
  ],
  KeySchema: [
    { AttributeName: "sk", KeyType: "RANGE" as const },
    { AttributeName: "pk", KeyType: "HASH" as const },
  ],
  GlobalSecondaryIndexes: [
    {
      IndexName: "byTotal",
      KeySchema: [{ AttributeName: "total", KeyType: "HASH" as const }],
      Projection: { ProjectionType: "INCLUDE" as const, NonKeyAttributes: ["status"] },
      IndexStatus: "CREATING" as const,
    },
  ],
  BillingModeSummary: { BillingMode: "PAY_PER_REQUEST" as const },
  StreamSpecification: { StreamEnabled: true, StreamViewType: "NEW_AND_OLD_IMAGES" as const },
  LatestStreamArn: "arn:aws:dynamodb:us-east-1:000000000000:table/orders/stream/x",
  ItemCount: 0,
}

test("a table's keys come with their types, partition first, whatever the schema's order", () => {
  const t = table(described)
  assert.deepEqual(t.keys, {
    partition: { name: "pk", type: "S" },
    sort: { name: "sk", type: "S" },
  })
  assert.equal(keyLabel(t.keys), "pk (S), sk (S)")
  assert.deepEqual(t.indexes, [
    {
      name: "byTotal",
      kind: "global",
      keys: { partition: { name: "total", type: "N" } },
      projection: "INCLUDE",
      included: ["status"],
      status: "CREATING",
    },
  ])
  assert.equal(t.billingMode, "PAY_PER_REQUEST")
  assert.equal(t.readCapacity, undefined)
  assert.equal(t.streamViewType, "NEW_AND_OLD_IMAGES")
  assert.equal(t.deletionProtection, false)
})

test("a table changes while it isn't active, or while an index builds", () => {
  assert.equal(tableChanging(table(described)), true)
  const built = { ...described, GlobalSecondaryIndexes: [] }
  assert.equal(tableChanging(table(built)), false)
  assert.equal(tableChanging(table({ ...built, TableStatus: "UPDATING" })), true)
})

test("a provisioned table has its capacity; a table without a stream has no stream", () => {
  const t = table({
    TableName: "old",
    ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 2 },
  })
  assert.equal(t.billingMode, "PROVISIONED")
  assert.equal(t.readCapacity, 5)
  assert.equal(t.writeCapacity, 2)
  assert.equal(t.streamViewType, undefined)
})

test("time to live names its attribute only while it's on", () => {
  assert.deepEqual(timeToLive({ TimeToLiveStatus: "ENABLED", AttributeName: "ttl" }), {
    status: "ENABLED",
    attribute: "ttl",
  })
  assert.deepEqual(timeToLive({ TimeToLiveStatus: "DISABLED", AttributeName: "ttl" }), {
    status: "DISABLED",
  })
  assert.deepEqual(timeToLive(undefined), { status: "DISABLED" })
})

test("saving tags untags what's gone and sets only what's new or changed", () => {
  const saved = [
    { key: "env", value: "dev" },
    { key: "team", value: "a" },
  ]
  const next = [
    { key: "env", value: "dev" },
    { key: "team ", value: "b" },
    { key: "new", value: "1" },
  ]
  assert.deepEqual(tagChanges(saved, next), {
    removed: [],
    set: [
      { Key: "team", Value: "b" },
      { Key: "new", Value: "1" },
    ],
  })
  assert.deepEqual(tagChanges(saved, [saved[0]]), { removed: ["team"], set: [] })
})
