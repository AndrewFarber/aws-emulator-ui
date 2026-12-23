// The Active services page's rows: names, links and categories.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { ServiceSummary } from "../src/api/types.ts"
import { activeCategories, type CustomConsole } from "../src/features/active/active-services.ts"

function summary(service: string, name: string, category: ServiceSummary["category"]) {
  return { service, name, category, operations: 1, notImplemented: 0 }
}

const summaries: ServiceSummary[] = [
  summary("sqs", "Amazon Simple Queue Service", "Application Integration"),
  summary("glue", "AWS Glue", "Analytics"),
  summary("s3", "Amazon Simple Storage Service", "Storage"),
]
const customConsoles = new Map<string, CustomConsole>([
  ["sqs", { label: "SQS", path: "/sqs" }],
  ["s3", { label: "S3", path: "/s3" }],
])
const categories = ["Analytics", "Application Integration", "Storage"] as const

test("a service with a custom console opens its first page, under its label", () => {
  const active = [{ service: "sqs", calls: 2, lastCall: "t" }]
  const [group] = activeCategories(active, summaries, categories, customConsoles)
  assert.deepEqual(group, {
    category: "Application Integration",
    rows: [{ service: "sqs", label: "SQS", customPath: "/sqs", calls: 2, lastCall: "t" }],
  })
})

test("a service without one has no custom page, and keeps its catalog name", () => {
  const active = [{ service: "glue", calls: 1, lastCall: "t" }]
  const [group] = activeCategories(active, summaries, categories, customConsoles)
  assert.equal(group.rows[0].label, "AWS Glue")
  assert.equal(group.rows[0].customPath, undefined)
})

test("categories come in the given order, each keeping the engine's order", () => {
  const active = [
    { service: "s3", calls: 1, lastCall: "3" },
    { service: "sqs", calls: 1, lastCall: "2" },
    { service: "glue", calls: 1, lastCall: "1" },
  ]
  const groups = activeCategories(active, summaries, categories, customConsoles)
  assert.deepEqual(
    groups.map((g) => g.category),
    ["Analytics", "Application Integration", "Storage"],
  )
})

test("a service the catalog doesn't list is skipped", () => {
  const active = [{ service: "gone", calls: 1, lastCall: "t" }]
  assert.deepEqual(activeCategories(active, summaries, categories, customConsoles), [])
})
