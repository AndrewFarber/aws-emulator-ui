// The generic console's groups and table rows, from small models.

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Member, OperationDescription, ServiceDescription, Shape } from "../src/api/types.ts"
import { consoleGroups, groupDocs, singular } from "../src/features/console/groups.ts"
import { inputFor, sameInput, tableOf } from "../src/features/console/items.ts"

/** A service whose model binds no resources, with these operations. */
function service(...names: string[]): ServiceDescription {
  return {
    catalog: "9.9.9",
    service: "thing",
    name: "Thing",
    protocol: "awsJson1_1",
    apiVersion: "2020-01-01",
    operations: names.map((name) => ({ name, implemented: true })),
    resources: [],
  }
}

function member(name: string, shape: string, required = false): Member {
  return { name, shape, required, location: "body" }
}

function structure(id: string, members: Member[]): Shape {
  return { id, type: "structure", members }
}

describe("groups", () => {
  test("a noun the model names, such as Alias, stays as it is", () => {
    const known = new Set(["Alias", "EventBus", "Database"])
    assert.equal(singular("Aliases", known), "Alias")
    assert.equal(singular("Alias", known), "Alias")
    assert.equal(singular("EventBuses", known), "EventBus")
    assert.equal(singular("Databases", known), "Database")
  })

  test("other nouns follow English", () => {
    assert.equal(singular("Policies"), "Policy")
    assert.equal(singular("Addresses"), "Address")
    assert.equal(singular("Buckets"), "Bucket")
  })

  test("KMS's aliases are one group: listed, created and deleted", () => {
    const groups = consoleGroups(
      service("ListAliases", "CreateAlias", "DeleteAlias", "UpdateAlias"),
    )
    assert.deepEqual(
      groups.map((group) => group.name),
      ["Alias"],
    )
    const [alias] = groups
    assert.equal(alias.list?.name, "ListAliases")
    assert.equal(alias.create?.name, "CreateAlias")
    assert.equal(alias.delete?.name, "DeleteAlias")
  })

  test("a plural the model names still lists its singular's group (SSM's Parameter)", () => {
    const groups = consoleGroups(
      service("DescribeParameters", "GetParameter", "GetParameters", "DeleteParameter"),
    )
    assert.deepEqual(
      groups.map((group) => group.name),
      ["Parameter"],
    )
    const [parameter] = groups
    assert.equal(parameter.list?.name, "DescribeParameters")
    assert.equal(parameter.read?.name, "GetParameter")
    assert.equal(parameter.delete?.name, "DeleteParameter")
  })

  test("a plural only singular verbs share with a list stays a list (CloudWatch's Alarm)", () => {
    const groups = consoleGroups(service("DescribeAlarms", "DeleteAlarms", "PutMetricAlarm"))
    const alarm = groups.find((group) => group.name === "Alarm")
    assert.equal(alarm?.list?.name, "DescribeAlarms")
    assert.equal(alarm?.read, undefined)
  })

  test("a group's docs are its list operation's, else its create operation's", () => {
    const list = { name: "ListThings", implemented: true, docs: "Lists things." }
    const create = { name: "CreateThing", implemented: true, docs: "Creates a thing." }
    const undocumented = { name: "ListThings", implemented: true }
    assert.equal(groupDocs({ name: "Thing", list, create, others: [] }), list)
    assert.equal(groupDocs({ name: "Thing", list: undocumented, create, others: [] }), create)
    assert.equal(groupDocs({ name: "Thing", list: undocumented, others: [] }), undefined)
  })

  test("EventBridge's event buses are one group, read by DescribeEventBus", () => {
    const groups = consoleGroups(
      service("ListEventBuses", "CreateEventBus", "DescribeEventBus", "DeleteEventBus"),
    )
    assert.deepEqual(
      groups.map((group) => group.name),
      ["EventBus"],
    )
    const [bus] = groups
    assert.equal(bus.list?.name, "ListEventBuses")
    assert.equal(bus.read?.name, "DescribeEventBus")
    assert.equal(bus.delete?.name, "DeleteEventBus")
  })
})

describe("rows", () => {
  const deleteById = structure("DeleteInput", [member("Id", "String", true)])
  const deleteByBucketAndKey = structure("DeleteObjectInput", [
    member("Bucket", "String", true),
    member("Key", "String", true),
  ])

  test("an item's required members come from its own members", () => {
    const row = { Id: "i-1", Name: "a" }
    assert.deepEqual(inputFor(deleteById, row, false), { Id: "i-1" })
  })

  test("an item lacking a required member gives no input, whatever else it has", () => {
    // Its one member isn't Id; sending Id="a" would delete something else.
    assert.equal(inputFor(deleteById, { Name: "a" }, false), undefined)
    assert.equal(inputFor(deleteByBucketAndKey, { Name: "a" }, false), undefined)
  })

  test("a bare value fills an input requiring exactly one member", () => {
    const deleteQueue = structure("DeleteQueueRequest", [member("QueueUrl", "String", true)])
    const row = { QueueUrls: "http://localhost/000000000000/q" }
    assert.deepEqual(inputFor(deleteQueue, row, true), {
      QueueUrl: "http://localhost/000000000000/q",
    })
    assert.equal(inputFor(deleteByBucketAndKey, row, true), undefined)
  })

  test("a member the row lacks comes from the input it was listed with (Lambda's aliases)", () => {
    const getAlias = structure("GetAliasRequest", [
      member("FunctionName", "String", true),
      member("Name", "String", true),
    ])
    const alias = {
      Name: "live",
      AliasArn: "arn:aws:lambda:us-east-1:000000000000:function:f:live",
    }
    assert.deepEqual(inputFor(getAlias, alias, false, { FunctionName: "f" }), {
      FunctionName: "f",
      Name: "live",
    })
    assert.equal(inputFor(getAlias, alias, false), undefined)
  })

  test("a bare value fills the one member its listed input doesn't", () => {
    const deleteVersion = structure("DeleteVersionRequest", [
      member("Bucket", "String", true),
      member("VersionId", "String", true),
    ])
    assert.deepEqual(inputFor(deleteVersion, { VersionIds: "v1" }, true, { Bucket: "b" }), {
      Bucket: "b",
      VersionId: "v1",
    })
  })

  test("a list of strings becomes bare rows; a list of structures, the items themselves", () => {
    const shapes = new Map<string, Shape>([
      ["String", { id: "String", type: "string" }],
      ["QueueUrlList", { id: "QueueUrlList", type: "list", element: "String" }],
      ["ListQueuesResult", structure("ListQueuesResult", [member("QueueUrls", "QueueUrlList")])],
      ["Thing", structure("Thing", [member("Id", "String")])],
      ["ThingList", { id: "ThingList", type: "list", element: "Thing" }],
      ["ListThingsOutput", structure("ListThingsOutput", [member("Things", "ThingList")])],
    ])
    const listQueues: OperationDescription = {
      name: "ListQueues",
      implemented: true,
      output: "ListQueuesResult",
    }
    assert.deepEqual(tableOf({ QueueUrls: ["u"] }, listQueues, shapes), {
      rows: [{ QueueUrls: "u" }],
      columns: ["QueueUrls"],
      bare: true,
    })
    const listThings: OperationDescription = {
      name: "ListThings",
      implemented: true,
      output: "ListThingsOutput",
    }
    assert.deepEqual(tableOf({ Things: [{ Id: "t" }] }, listThings, shapes), {
      rows: [{ Id: "t" }],
      columns: ["Id"],
      bare: false,
    })
  })

  test("the same input names the same item", () => {
    assert.equal(sameInput({ Id: "a" }, { Id: "a" }), true)
    assert.equal(sameInput({ Id: "a" }, { Id: "b" }), false)
    assert.equal(sameInput({ Bucket: "b", Key: "k" }, { Bucket: "b" }), false)
    assert.equal(sameInput(undefined, { Id: "a" }), false)
  })
})
