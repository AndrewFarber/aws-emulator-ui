// S3 objects in the console: addresses, previews, versions, batches.

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  batches,
  contentTypeFor,
  copySource,
  keyProblem,
  objectUrl,
  pairsProblem,
  pairsRecord,
  previewOf,
  s3Uri,
  versionRows,
} from "../src/features/s3/objects.ts"

const base64 = (text: string) => Buffer.from(text).toString("base64")

describe("addresses", () => {
  test("a copy source encodes each key segment once, and names a version", () => {
    assert.equal(copySource("b", "a b/c+d.txt"), "b/a%20b/c%2Bd.txt")
    assert.equal(copySource("b", "k", "v/1"), "b/k?versionId=v%2F1")
  })

  test("the S3 URI keeps the key; the instance's URL is path-style and encoded", () => {
    assert.equal(s3Uri("b", "a b/c.txt"), "s3://b/a b/c.txt")
    assert.equal(
      objectUrl("https://127.0.0.1:9297/", "b", "a b/c.txt"),
      "https://127.0.0.1:9297/b/a%20b/c.txt",
    )
  })

  test("a key must be 1 to 1024 bytes", () => {
    assert.equal(keyProblem("a/b.json"), undefined)
    assert.equal(keyProblem(""), "Enter a key.")
    assert.equal(keyProblem("é".repeat(513)), "Keys are at most 1024 bytes.")
  })
})

describe("typed objects", () => {
  test("their content type follows the key's extension, else text/plain", () => {
    assert.equal(contentTypeFor("seed/order.JSON"), "application/json")
    assert.equal(contentTypeFor("a.b/rows.csv"), "text/csv")
    assert.equal(contentTypeFor("a.json/readme"), "text/plain")
    assert.equal(contentTypeFor("notes"), "text/plain")
  })
})

describe("previews", () => {
  const start = (text: string, contentType?: string, truncated = false) => ({
    base64: base64(text),
    size: truncated ? text.length + 100 : text.length,
    truncated,
    contentType,
  })

  test("whole JSON is formatted, by content type or by key", () => {
    assert.deepEqual(previewOf(start('{"a":1}', "application/json"), "x"), {
      kind: "json",
      text: '{\n  "a": 1\n}',
    })
    assert.equal(previewOf(start('{"a":1}', "binary/octet-stream"), "x.json").kind, "json")
  })

  test("cut-off or invalid JSON shows as text", () => {
    assert.deepEqual(previewOf(start('{"a":', "application/json", true), "x"), {
      kind: "text",
      text: '{"a":',
    })
    assert.equal(previewOf(start("not json", "application/json"), "x").kind, "text")
  })

  test("text cut inside a character drops its partial bytes", () => {
    const bytes = Buffer.from("añb").subarray(0, 2) // "a" and half of "ñ"
    const preview = previewOf(
      { base64: bytes.toString("base64"), size: 4, truncated: true, contentType: "text/plain" },
      "x.txt",
    )
    assert.deepEqual(preview, { kind: "text", text: "a" })
  })

  test("whole images show from a data URL; others as hex", () => {
    const png = { base64: "iVBORw0KGgo=", size: 8, truncated: false, contentType: "image/png" }
    assert.deepEqual(previewOf(png, "x.png"), {
      kind: "image",
      src: "data:image/png;base64,iVBORw0KGgo=",
    })
    const binary = {
      base64: Buffer.from([0, 255, 16]).toString("base64"),
      size: 3,
      truncated: false,
    }
    assert.deepEqual(previewOf(binary, "x.bin"), { kind: "binary", hex: "00000000  00 ff 10" })
  })

  test("an empty object says so", () => {
    assert.deepEqual(previewOf({ base64: "", size: 0, truncated: false }, "x"), { kind: "empty" })
  })
})

describe("versions and batches", () => {
  test("versions and delete markers are one list, by key, newest first", () => {
    const rows = versionRows(
      [
        { Key: "a", VersionId: "1", IsLatest: false, LastModified: "2026-01-01", Size: 3 },
        { Key: "b", VersionId: "3", IsLatest: true, LastModified: "2026-01-03", Size: 5 },
      ],
      [{ Key: "a", VersionId: "2", IsLatest: true, LastModified: "2026-01-02" }],
    )
    assert.deepEqual(
      rows.map((r) => [r.key, r.versionId, r.latest, r.deleteMarker, r.size]),
      [
        ["a", "2", true, true, undefined],
        ["a", "1", false, false, 3],
        ["b", "3", true, false, 5],
      ],
    )
  })

  test("bulk deletes go in batches of 1000", () => {
    const keys = Array.from({ length: 2001 }, (_, i) => i)
    assert.deepEqual(
      batches(keys).map((b) => b.length),
      [1000, 1000, 1],
    )
  })
})

describe("tags and metadata", () => {
  test("every key is named, once", () => {
    assert.equal(pairsProblem([{ key: "a", value: "1" }]), undefined)
    assert.equal(pairsProblem([{ key: " ", value: "1" }]), "Every key needs a name.")
    assert.equal(
      pairsProblem([
        { key: "a", value: "1" },
        { key: "a ", value: "2" },
      ]),
      "Keys must differ.",
    )
  })

  test("pairs become a record with trimmed keys", () => {
    assert.deepEqual(pairsRecord([{ key: " owner ", value: "me" }]), { owner: "me" })
  })
})
