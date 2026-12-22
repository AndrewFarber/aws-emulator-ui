// The Catalog page's line about which releases have catalogs.

import assert from "node:assert/strict"
import { test } from "node:test"

import { catalogsText, catalogToDownload, listInWords } from "../src/features/catalog/releases.ts"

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

test("the page offers the instance's own release's catalog only when it's assumed", () => {
  assert.equal(catalogToDownload("1.0.1296", "1.0.1325", true), "1.0.1296")
  // Its own catalog: nothing to download.
  assert.equal(catalogToDownload("1.0.1325", "1.0.1325", true), undefined)
  // An external instance's release is unknown.
  assert.equal(catalogToDownload(undefined, "1.0.1325", true), undefined)
  // An engine without a folder for catalogs downloads none.
  assert.equal(catalogToDownload("1.0.1296", "1.0.1325", false), undefined)
})
