// A key value store's keys as people read, paste and export them (kvs-data.ts).

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  byteLength,
  changesOf,
  exportKeys,
  formattedJson,
  keyProblem,
  keysMissingFrom,
  matchesFilter,
  parseKeys,
  valueProblem,
} from "../src/features/cloudfront-functions/kvs-data.ts"

describe("AWS's quotas", () => {
  test("keys up to 512 bytes, values up to 1024, counted in UTF-8", () => {
    assert.equal(keyProblem("k".repeat(512)), undefined)
    assert.match(keyProblem("k".repeat(513)) ?? "", /512 bytes/)
    assert.equal(keyProblem(""), "Enter a key.")
    assert.equal(valueProblem("v".repeat(1024)), undefined)
    assert.match(valueProblem("v".repeat(1025)) ?? "", /1024 bytes/)
    assert.equal(byteLength("é"), 2)
    assert.match(valueProblem("é".repeat(513)) ?? "", /1024 bytes/)
  })
})

describe("pasted keys", () => {
  test("AWS's import format", () => {
    const text = JSON.stringify({
      data: [
        { key: "beta", value: '{"on":true}' },
        { key: "a", value: "1" },
      ],
    })
    assert.deepEqual(parseKeys(text), {
      keys: [
        { key: "beta", value: '{"on":true}' },
        { key: "a", value: "1" },
      ],
    })
  })

  test("key=value lines keep the value's spaces and skip blank lines", () => {
    assert.deepEqual(parseKeys("greeting=  hello \n\ncolor=a=b\n"), {
      keys: [
        { key: "greeting", value: "  hello " },
        { key: "color", value: "a=b" },
      ],
    })
  })

  test("problems: bad JSON, a wrong shape, a line without =, a duplicate, a quota", () => {
    assert.match(parseKeys("{nope").problem ?? "", /Not valid JSON/)
    assert.match(parseKeys('{"items": []}').problem ?? "", /as AWS imports/)
    assert.match(parseKeys('{"data": [{"key": "a", "value": 1}]}').problem ?? "", /Item 1/)
    assert.equal(parseKeys("a=1\nnope").problem, "Line 2 has no key=value.")
    assert.equal(parseKeys("a=1\na=2").problem, "a is there twice.")
    assert.match(parseKeys(`big=${"v".repeat(1025)}`).problem ?? "", /^big: Values are at most/)
  })

  test("export is the import format, and reads back", () => {
    const keys = [
      { key: "a", value: "1" },
      { key: "b", value: "two\nlines" },
    ]
    assert.deepEqual(parseKeys(exportKeys(keys)).keys, keys)
  })
})

describe("changes", () => {
  test("at most 50 keys a change, deletes first", () => {
    const puts = Array.from({ length: 60 }, (_, i) => ({ key: `p${i}`, value: "x" }))
    const changes = changesOf(puts, ["old1", "old2"])
    assert.deepEqual(
      changes.map((c) => [c.deletes.length, c.puts.length]),
      [
        [2, 48],
        [0, 12],
      ],
    )
    assert.deepEqual(changes[0].deletes, ["old1", "old2"])
    assert.deepEqual(changesOf([], []), [])
  })

  test("replacing every key deletes the ones the import doesn't name", () => {
    const current = [
      { key: "a", value: "1" },
      { key: "b", value: "2" },
    ]
    assert.deepEqual(keysMissingFrom(current, [{ key: "b", value: "3" }]), ["a"])
  })
})

describe("reading keys", () => {
  test("JSON objects and arrays are formatted; anything else isn't", () => {
    assert.equal(formattedJson('{"on":true}'), '{\n  "on": true\n}')
    assert.equal(formattedJson("[1,2]"), "[\n  1,\n  2\n]")
    assert.equal(formattedJson("42"), undefined)
    assert.equal(formattedJson("{broken"), undefined)
  })

  test("the filter matches a key or a value, ignoring case", () => {
    const entry = { key: "Beta-Flag", value: "ON" }
    assert.equal(matchesFilter(entry, "beta"), true)
    assert.equal(matchesFilter(entry, "on"), true)
    assert.equal(matchesFilter(entry, "off"), false)
    assert.equal(matchesFilter(entry, "  "), true)
  })
})
