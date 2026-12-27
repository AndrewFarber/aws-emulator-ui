// Tests scripts/fetch-verified.mjs, fetch-catalog.mjs and fetch-electron.mjs
// against a local HTTP server. `just test-ci` runs it.

import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { fetchCatalog } from "./fetch-catalog.mjs"
import { electronPins } from "./fetch-electron.mjs"
import { fetchVerified, sha256 } from "./fetch-verified.mjs"

/** What the server serves, by path, and how many requests it got. */
const served = new Map()
let requests = 0
let base = ""
const server = createServer((request, response) => {
  requests += 1
  const body = served.get(request.url)
  response.statusCode = body === undefined ? 404 : 200
  response.end(body)
})

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

function tempDir() {
  return mkdtempSync(join(tmpdir(), "aws-emulator-ui-fetch-test-"))
}

describe("fetchVerified", () => {
  test("a file with the pinned SHA-256 is kept", async () => {
    served.set("/a", "hello")
    const dest = join(tempDir(), "sub", "a")
    await fetchVerified(`${base}/a`, sha256("hello"), dest)
    assert.equal(readFileSync(dest, "utf8"), "hello")
  })

  test("a file with another SHA-256 is refused, and nothing is left", async () => {
    served.set("/b", "tampered")
    const dest = join(tempDir(), "b")
    await assert.rejects(fetchVerified(`${base}/b`, sha256("original"), dest), /SHA-256 is/)
    assert.equal(existsSync(dest), false)
    assert.equal(existsSync(`${dest}.partial`), false)
  })

  test("a file already there with the pinned SHA-256 isn't fetched again", async () => {
    const dest = join(tempDir(), "c")
    writeFileSync(dest, "kept")
    const before = requests
    await fetchVerified(`${base}/missing`, sha256("kept"), dest)
    assert.equal(requests, before)
  })

  test("a failed request, and a pin that isn't a SHA-256, are errors", async () => {
    await assert.rejects(fetchVerified(`${base}/none`, sha256("x"), join(tempDir(), "d")), /404/)
    await assert.rejects(fetchVerified(`${base}/a`, "abc", join(tempDir(), "e")), /isn't a SHA-256/)
  })
})

describe("fetchCatalog", () => {
  /** A checkout pinning release 1.0.1, whose shipped-catalog.json lists the files. */
  function checkout(files) {
    const root = tempDir()
    mkdirSync(join(root, "src/engine"), { recursive: true })
    const hashes = Object.fromEntries(Object.entries(files).map(([name, body]) => [name, sha256(body)]))
    writeFileSync(
      join(root, "src/engine/release.json"),
      JSON.stringify({ release: "1.0.1", sha256: {} }),
    )
    writeFileSync(join(root, "src/engine/shipped-catalog.json"), JSON.stringify({ files: hashes }))
    return root
  }

  test("every file the manifest names lands in catalogs/<release>", async () => {
    served.set("/catalog-1.0.1/catalog.json", "{}")
    served.set("/catalog-1.0.1/s3.json.gz", "gz")
    const root = checkout({ "catalog.json": "{}", "s3.json.gz": "gz" })
    const folder = await fetchCatalog(root, base)
    assert.equal(folder, join(root, "src/engine/catalogs/1.0.1"))
    assert.equal(readFileSync(join(folder, "s3.json.gz"), "utf8"), "gz")
  })

  test("a link at catalogs (just dev-catalog-install's, into the Nix store) is refused", async () => {
    const root = checkout({ "catalog.json": "{}" })
    symlinkSync(tempDir(), join(root, "src/engine/catalogs"))
    await assert.rejects(fetchCatalog(root, base), /is a link/)
  })
})

describe("electron pins", () => {
  test("the pins are for the Electron package.json pins, with a zip per platform and arch", async () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..")
    const pins = await electronPins(root)
    for (const zip of [
      "darwin-arm64",
      "darwin-x64",
      "linux-arm64",
      "linux-x64",
      "win32-arm64",
      "win32-x64",
    ]) {
      assert.match(pins.sha256[zip], /^[0-9a-f]{64}$/, zip)
    }
  })

  test("pins for another Electron are refused", async () => {
    const root = tempDir()
    mkdirSync(join(root, "src/desktop"), { recursive: true })
    writeFileSync(join(root, "src/desktop/electron-zips.json"), JSON.stringify({ version: "1.0.0", sha256: {} }))
    writeFileSync(
      join(root, "src/desktop/package.json"),
      JSON.stringify({ devDependencies: { electron: "2.0.0" } }),
    )
    await assert.rejects(electronPins(root), /is for 1\.0\.0/)
  })
})
