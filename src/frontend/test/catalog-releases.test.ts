// The Catalog page's line about which releases have catalogs.

import assert from "node:assert/strict"
import { test } from "node:test"

import { catalogsText, listInWords } from "../src/features/catalog/releases.ts"

test("releases read as a list in words", () => {
  assert.equal(listInWords([]), "")
  assert.equal(listInWords(["1.0.1296"]), "1.0.1296")
  assert.equal(listInWords(["1.0.1296", "1.0.1325"]), "1.0.1296 and 1.0.1325")
  assert.equal(listInWords(["1.0.1", "1.0.2", "1.0.3"]), "1.0.1, 1.0.2 and 1.0.3")
})

test("the catalogs line names every release with one", () => {
  assert.equal(
    catalogsText(["1.0.1325"]),
    "AWS Emulator UI has a catalog for AWS Emulator 1.0.1325.",
  )
  assert.equal(
    catalogsText(["1.0.1296", "1.0.1325"]),
    "AWS Emulator UI has catalogs for AWS Emulator 1.0.1296 and 1.0.1325.",
  )
  assert.equal(catalogsText([]), "AWS Emulator UI has no catalogs.")
})
