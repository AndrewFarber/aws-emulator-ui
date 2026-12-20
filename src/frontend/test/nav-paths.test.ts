// Which left panel entry is current.

import assert from "node:assert/strict"
import { test } from "node:test"

import { catalogEntries, catalogIsCurrent, listedServices } from "../src/components/nav-paths.ts"

test("Catalog is current for the list and for services the panel doesn't list", () => {
  assert.equal(catalogIsCurrent("/catalog", ["sqs"]), true)
  assert.equal(catalogIsCurrent("/catalog/dynamodb/console", ["sqs"]), true)
  assert.equal(catalogIsCurrent("/sqs", ["sqs"]), false)
})

test("a listed service's catalog pages are its own, not Catalog's", () => {
  assert.equal(catalogIsCurrent("/catalog/sqs", ["sqs"]), false)
  assert.equal(catalogIsCurrent("/catalog/sqs/console", ["sqs"]), false)
})

test("an enabled service the catalog no longer has leaves Catalog current", () => {
  // The panel lists only what the catalog knows, so `gone` has no entry there.
  assert.equal(catalogIsCurrent("/catalog/gone", []), true)
})

test("while the catalog's services are unknown, every enabled service counts as listed", () => {
  // Loading, failed, or no instance: /catalog/sqs/console stays SQS's, not Catalog's.
  const listed = listedServices(["sqs"], undefined)
  assert.equal(catalogIsCurrent("/catalog/sqs/console", listed), false)
})

test("once known, the listed services are the enabled ones the catalog has", () => {
  assert.deepEqual(listedServices(["sqs", "gone"], ["s3", "sqs"]), ["sqs"])
})

test("a service with a custom console lists Operations only, current on its generic console too", () => {
  assert.deepEqual(catalogEntries("sqs", true, "/catalog/sqs/console"), [
    { label: "Operations", path: "/catalog/sqs", current: true },
  ])
  assert.deepEqual(
    catalogEntries("athena", false, "/catalog/athena/console").map((e) => [e.label, e.current]),
    [
      ["Console", true],
      ["Operations", false],
    ],
  )
})
