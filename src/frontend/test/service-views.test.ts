// The custom consoles' pages in the left panel (features/service-views.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import { isUnder } from "../src/components/nav-paths.ts"
import { serviceViews } from "../src/features/service-views.ts"

test("a service's pages are siblings, so only one is current at a time", () => {
  for (const view of serviceViews) {
    for (const page of view.pages) {
      for (const other of view.pages) {
        if (page === other) continue
        assert.ok(
          !isUnder(other.path, page.path),
          `${view.service}: ${other.path} is under ${page.path}, so both count as current there`,
        )
      }
    }
  }
})
