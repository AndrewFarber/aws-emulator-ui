// Parameter values in the console: showing, copying, pasting, exporting, batches, tags.

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { batches, tagChanges } from "../src/api/ssm/changes.ts"
import {
  cliCommand,
  defaultKey,
  keyChoice,
  keyIdOf,
  parameterCount,
  parsePasted,
  pasteFormat,
  resolveReference,
  showValue,
  toEnvLines,
  toJsonObject,
} from "../src/features/ssm/values.ts"

describe("showing a value", () => {
  test("a JSON object or array is formatted", () => {
    assert.deepEqual(showValue('{"debug":true}'), { kind: "json", text: '{\n  "debug": true\n}' })
    assert.deepEqual(showValue("[1,2]"), { kind: "json", text: "[\n  1,\n  2\n]" })
  })

  test("anything else is shown as written", () => {
    assert.deepEqual(showValue("db.local"), { kind: "text", text: "db.local" })
    assert.deepEqual(showValue("{not json"), { kind: "text", text: "{not json" })
    assert.deepEqual(showValue("42"), { kind: "text", text: "42" })
  })
})

describe("copying", () => {
  test("a dynamic reference is ssm, or ssm-secure for a SecureString, pinned or not", () => {
    assert.equal(resolveReference("/app/host", "String", 3), "{{resolve:ssm:/app/host:3}}")
    assert.equal(resolveReference("/app/pw", "SecureString", 1), "{{resolve:ssm-secure:/app/pw:1}}")
    assert.equal(resolveReference("/app/host", "StringList"), "{{resolve:ssm:/app/host}}")
  })

  test("the CLI command reads through the run folder, decrypting a SecureString", () => {
    // The run folder's config names the endpoint and the CA, and its keys sign the call.
    assert.equal(
      cliCommand("/app/pw", "SecureString", {
        endpoint: "https://127.0.0.1:9297",
        region: "eu-west-1",
        runDir: "/home/my name/.aws/emulator/9297",
      }),
      "AWS_CONFIG_FILE='/home/my name/.aws/emulator/9297/config'" +
        " AWS_SHARED_CREDENTIALS_FILE='/home/my name/.aws/emulator/9297/emulator_credentials'" +
        " AWS_CA_BUNDLE='/home/my name/.aws/emulator/9297/ca.pem'" +
        " AWS_REGION=eu-west-1" +
        " aws ssm get-parameter --name /app/pw --with-decryption",
    )
    // An external instance: no run folder here, so its endpoint and region.
    assert.equal(
      cliCommand("/app/my host", "String", {
        endpoint: "https://127.0.0.1:4566",
        region: "us-east-1",
      }),
      "aws ssm get-parameter --name '/app/my host' --endpoint-url https://127.0.0.1:4566" +
        " --region us-east-1",
    )
  })
})

describe("pasting", () => {
  test("text starting with { is JSON, anything else .env lines", () => {
    assert.equal(pasteFormat('  {"a": 1}'), "json")
    assert.equal(pasteFormat("A=1"), "env")
  })

  test("a JSON object gives one parameter per key, nested keys joined with /", () => {
    const pasted = parsePasted(
      '{"db": {"host": "db.local", "port": 5432}, "debug": true, "hosts": ["a", "b"]}',
      "/app/dev/",
    )
    assert.deepEqual(pasted, {
      parameters: [
        { name: "/app/dev/db/host", value: "db.local" },
        { name: "/app/dev/db/port", value: "5432" },
        { name: "/app/dev/debug", value: "true" },
        { name: "/app/dev/hosts", value: '["a","b"]' },
      ],
      problems: [],
    })
  })

  test("keys with / name deeper paths, as a path's JSON copy writes them", () => {
    assert.deepEqual(parsePasted('{"db/host": "x"}', "/app/").parameters, [
      { name: "/app/db/host", value: "x" },
    ])
  })

  test("null, empty values and invalid JSON are problems, not parameters", () => {
    assert.deepEqual(parsePasted('{"a": null, "b": "", "c": "ok"}', "/"), {
      parameters: [{ name: "/c", value: "ok" }],
      problems: [
        "/a is null; a parameter needs a value.",
        "/b is empty; a parameter needs a value.",
      ],
    })
    const invalid = parsePasted("{oops", "/")
    assert.equal(invalid.parameters.length, 0)
    assert.match(invalid.problems[0], /^Not valid JSON/)
  })

  test(".env lines give one parameter per KEY=value, skipping comments and quotes", () => {
    const text = [
      "# database",
      "export DB_HOST=db.local",
      'DB_NAME="app db"',
      "TOKEN='a=b'",
      "",
      "not a line",
    ].join("\n")
    assert.deepEqual(parsePasted(text, "/app/"), {
      parameters: [
        { name: "/app/DB_HOST", value: "db.local" },
        { name: "/app/DB_NAME", value: "app db" },
        { name: "/app/TOKEN", value: "a=b" },
      ],
      problems: ["Line 6 isn't KEY=value."],
    })
  })

  test("a name given twice is written once", () => {
    assert.deepEqual(parsePasted("A=1\nA=2", "/"), {
      parameters: [{ name: "/A", value: "1" }],
      problems: ["/A appears twice; only the first is written."],
    })
  })
})

describe("copying a path out", () => {
  const read = [
    { name: "/app/dev/db/host", type: "String" as const, value: "db.local", hidden: false },
    { name: "/app/dev/greeting", type: "String" as const, value: "hello there", hidden: false },
    { name: "/app/dev/password", type: "SecureString" as const, value: "", hidden: true },
  ]

  test("as JSON keyed by the names under the path, which pasting reads back", () => {
    // The SecureString read without decryption is left out, here and in .env lines.
    const json = toJsonObject(read, "/app/dev/")
    assert.deepEqual(JSON.parse(json), { "db/host": "db.local", greeting: "hello there" })
    assert.deepEqual(parsePasted(json, "/app/dev/").parameters, [
      { name: "/app/dev/db/host", value: "db.local" },
      { name: "/app/dev/greeting", value: "hello there" },
    ])
  })

  test("as .env lines in capitals, quoting values with spaces", () => {
    assert.equal(toEnvLines(read, "/app/dev/"), 'DB_HOST=db.local\nGREETING="hello there"')
  })
})

describe("batches and tags", () => {
  test("a count of parameters is in words", () => {
    assert.equal(parameterCount(1), "1 parameter")
    assert.equal(parameterCount(0), "0 parameters")
    assert.equal(parameterCount(3), "3 parameters")
  })

  test("names go in tens", () => {
    const names = Array.from({ length: 23 }, (_, i) => `/p/${i}`)
    assert.deepEqual(
      batches(names).map((b) => b.length),
      [10, 10, 3],
    )
  })

  test("saving tags removes the dropped keys and adds the new or changed ones", () => {
    const saved = [
      { key: "team", value: "x" },
      { key: "env", value: "dev" },
      { key: "keep", value: "same" },
    ]
    const edited = [
      { key: "team", value: "y" },
      { key: "keep", value: "same" },
      { key: " owner ", value: "me" },
    ]
    assert.deepEqual(tagChanges(saved, edited), {
      add: [
        { key: "team", value: "y" },
        { key: "owner", value: "me" },
      ],
      remove: ["env"],
    })
  })
})

describe("KMS keys", () => {
  test("SSM's default key is the picker's default, and sends no KeyId", () => {
    assert.equal(keyChoice(""), defaultKey)
    assert.equal(keyChoice("alias/aws/ssm"), defaultKey)
    assert.equal(keyIdOf(defaultKey), undefined)
  })

  test("any other key is picked and sent as named", () => {
    assert.equal(keyChoice("alias/app"), "alias/app")
    assert.equal(keyIdOf("alias/app"), "alias/app")
  })
})
