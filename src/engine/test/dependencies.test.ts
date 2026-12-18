// The engine's dependencies: the AWS SDK's core calls every catalogued service
// from its model, the per-service SDK packages are only types, and the CDK
// toolkit loads.

import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { sdkServiceFor } from "../src/calls/sdk-service.ts"
import { CatalogStore } from "../src/catalog/store.ts"

const engine = fileURLToPath(new URL("..", import.meta.url))

test("every catalogued service has a protocol, a signing name and a Command per operation", async () => {
  const store = new CatalogStore(join(engine, "catalogs"))
  for (const release of store.releases()) {
    const catalog = await store.catalog(release)
    for (const { service: id } of catalog.services) {
      const service = sdkServiceFor(await store.document(release, id))
      assert.ok(service.signingName, `${release} ${id}: no signing name`)
      for (const operation of (await store.service(release, id)).operations) {
        // Builds the SDK's schema of every shape the operation reaches.
        assert.equal(
          typeof service.command(operation.name),
          "function",
          `${release} ${id} ${operation.name}`,
        )
      }
    }
  }
})

test("the AWS SDK's client packages are only types: dev dependencies, imported as types", () => {
  const manifest = JSON.parse(readFileSync(join(engine, "package.json"), "utf8")) as {
    dependencies: Record<string, string>
  }
  const clientPackage = /^@aws-sdk\/client-/
  assert.deepEqual(
    Object.keys(manifest.dependencies).filter((name) => clientPackage.test(name)),
    [],
  )
  const files = readdirSync(join(engine, "src"), { recursive: true, encoding: "utf8" })
  for (const file of files.filter((name) => name.endsWith(".ts"))) {
    const source = readFileSync(join(engine, "src", file), "utf8")
    for (const line of source.split("\n").filter((l) => l.includes('"@aws-sdk/client-'))) {
      assert.match(line, /^(import|export) type /, `${file}: ${line}`)
    }
  }
})

test("the CDK toolkit loads", async () => {
  const { Toolkit } = await import("@aws-cdk/toolkit-lib")
  assert.equal(typeof Toolkit, "function")
})
