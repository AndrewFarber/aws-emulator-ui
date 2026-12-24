// A page names an instance and its region in its copy with whereText, never by
// rendering `where` itself: React can't render an object, so the page would
// crash, and the type-checker lets a fragment's child through (rule 16).

import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const src = fileURLToPath(new URL("../src/", import.meta.url))

/** Every .tsx file under folder. */
function tsxFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return tsxFiles(path)
    return name.endsWith(".tsx") ? [path] : []
  })
}

test("no page renders where (instance and region) as text", () => {
  // {where} or {props.where} as a child, not as a prop's value (where={where}).
  const rendered = /[^=]\{(props\.)?where\}/
  const found = tsxFiles(src).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, i) => ({ line, at: `${file.slice(src.length)}:${i + 1}` }))
      .filter(({ line }) => rendered.test(line))
      .map(({ at }) => at),
  )
  assert.deepEqual(found, [], "use {whereText(where)} instead")
})

test("the pages that call any service by name say where that service's calls go", () => {
  // A global service is called in its home region, so the copy names that one.
  const anyService = ["features/catalog/call-panel.tsx", "features/console/generic-console.tsx"]
  const withoutService = /whereText\((props\.)?where\)/
  const found = anyService.filter((file) =>
    withoutService.test(readFileSync(join(src, file), "utf8")),
  )
  assert.deepEqual(found, [], "use whereText(where, service)")
})
