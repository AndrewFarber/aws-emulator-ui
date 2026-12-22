// Ordering Choose services' rows by a column.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { ServiceSummary } from "../src/api/types.ts"
import { nextSort, sortServices } from "../src/features/services/sort.ts"

function summary(service: string, name: string, notImplemented: number): ServiceSummary {
  return { service, name, category: "Storage", operations: 10, notImplemented }
}

const s3 = summary("s3", "Amazon Simple Storage Service", 5)
const efs = summary("efs", "Amazon Elastic File System", 5)
const backup = summary("backup", "AWS Backup", 1)
const all = [s3, backup, efs]

function ids(services: ServiceSummary[]): string[] {
  return services.map((s) => s.service)
}

test("by name, ascending and descending", () => {
  assert.deepEqual(ids(sortServices(all, { column: "name", direction: "ascending" })), [
    "efs",
    "s3",
    "backup",
  ])
  assert.deepEqual(ids(sortServices(all, { column: "name", direction: "descending" })), [
    "backup",
    "s3",
    "efs",
  ])
})

test("by ID", () => {
  assert.deepEqual(ids(sortServices(all, { column: "service", direction: "ascending" })), [
    "backup",
    "efs",
    "s3",
  ])
})

test("by operations not implemented, as numbers, ties by name", () => {
  const many = summary("ec2", "Amazon EC2", 40)
  const rows = [...all, many]
  assert.deepEqual(ids(sortServices(rows, { column: "notImplemented", direction: "ascending" })), [
    "backup",
    "efs",
    "s3",
    "ec2",
  ])
  assert.deepEqual(ids(sortServices(rows, { column: "notImplemented", direction: "descending" })), [
    "ec2",
    "s3",
    "efs",
    "backup",
  ])
})

test("sorting leaves its input as it was", () => {
  const rows = [...all]
  sortServices(rows, { column: "service", direction: "ascending" })
  assert.deepEqual(rows, all)
})

test("a column's header flips its direction; another column starts ascending", () => {
  const byName = { column: "name", direction: "ascending" } as const
  assert.deepEqual(nextSort(byName, "name"), { column: "name", direction: "descending" })
  assert.deepEqual(nextSort(nextSort(byName, "name"), "name"), byName)
  assert.deepEqual(nextSort(byName, "service"), { column: "service", direction: "ascending" })
})
