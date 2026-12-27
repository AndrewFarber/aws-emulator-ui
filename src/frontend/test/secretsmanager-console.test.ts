// The Secrets Manager console's plain logic: the value editor's drafts, how a
// value shows, references to copy, searching and deleting the list, rotation
// and generated passwords.

import assert from "node:assert/strict"
import { test } from "node:test"
import { lambdaFunctionName } from "../src/api/lambda/map.ts"

import type { Secret } from "../src/api/secretsmanager/client.ts"
import {
  deletionFailures,
  deletionPlan,
  recoveryWindowProblem,
  searchWords,
  secretMatches,
  shownSecrets,
} from "../src/features/secretsmanager/list.ts"
import { passwordOptionsProblem } from "../src/features/secretsmanager/password-options.ts"
import { getValueCommand, resolveReference } from "../src/features/secretsmanager/references.ts"
import {
  rotationForm,
  rotationFormProblem,
  rotationPolling,
  rotationSchedule,
  rotationSetup,
  rotationWaitMs,
} from "../src/features/secretsmanager/rotation.ts"
import {
  draftFromValue,
  draftProblem,
  draftValue,
  emptyDraft,
  formatJson,
  newPair,
  valueView,
  withDatabaseCredentials,
} from "../src/features/secretsmanager/value-draft.ts"

/** A draft's pairs without their ids, which only keep React's rows stable. */
function pairsOf(draft: { pairs: { key: string; value: string }[] }) {
  return draft.pairs.map(({ key, value }) => ({ key, value }))
}

test("a JSON object of strings starts the editor as pairs", () => {
  const draft = draftFromValue('{"username":"admin","password":"pw1"}')
  assert.equal(draft.mode, "pairs")
  assert.deepEqual(pairsOf(draft), [
    { key: "username", value: "admin" },
    { key: "password", value: "pw1" },
  ])
  // Changing one field keeps the others.
  const second = draft.pairs[1]
  assert.ok(second)
  second.value = "pw2"
  assert.equal(draftValue(draft), '{"username":"admin","password":"pw2"}')
})

test("a value pairs would change starts the editor as its text, exactly as stored", () => {
  for (const text of ['{"port":5432,"host":"h"}', '{"nested":{"a":"b"}}', "plain-token", "{}"]) {
    const draft = draftFromValue(text)
    assert.equal(draft.mode, "text", text)
    assert.equal(draftValue(draft), text)
  }
})

test("a draft needs a value, distinct keys, and at most 65,536 bytes", () => {
  assert.equal(draftProblem(emptyDraft()), "Enter a value.")
  const pairs = { mode: "pairs" as const, text: "", pairs: [newPair("a", "1"), newPair("a", "2")] }
  assert.equal(draftProblem(pairs), 'The key "a" appears more than once.')
  assert.equal(draftProblem({ ...pairs, pairs: [newPair()] }), "Add at least one key.")
  const big = { mode: "text" as const, text: "é".repeat(32_769), pairs: [] }
  assert.equal(draftProblem(big), "The value is 65538 bytes; the most is 65536.")
  assert.equal(draftProblem({ ...big, text: "ok" }), undefined)
})

test("database credentials add their fields and keep what's typed", () => {
  const pairs = withDatabaseCredentials([newPair("password", "typed"), newPair(), newPair("x", "")])
  assert.deepEqual(
    pairs.map((p) => p.key),
    ["password", "x", "username", "engine", "host", "port", "dbname"],
  )
  assert.equal(pairs[0]?.value, "typed")
})

test("a flat JSON object shows as fields; other JSON formatted; other text as is", () => {
  assert.deepEqual(valueView('{"user":"a","port":5432,"tls":true,"none":null}'), {
    kind: "fields",
    fields: [
      { key: "user", value: "a" },
      { key: "port", value: "5432" },
      { key: "tls", value: "true" },
      { key: "none", value: "null" },
    ],
  })
  assert.deepEqual(valueView('{"a":{"b":1}}'), {
    kind: "json",
    text: '{\n  "a": {\n    "b": 1\n  }\n}',
  })
  assert.deepEqual(valueView("[1,2]"), { kind: "json", text: "[\n  1,\n  2\n]" })
  assert.deepEqual(valueView("plain"), { kind: "text", text: "plain" })
  assert.deepEqual(valueView('"quoted"'), { kind: "text", text: '"quoted"' })
  assert.equal(formatJson("not json"), undefined)
})

test("a CloudFormation reference names the secret, and a field of its JSON value", () => {
  assert.equal(resolveReference("app/dev/db"), "{{resolve:secretsmanager:app/dev/db}}")
  assert.equal(
    resolveReference("app/dev/db", "password"),
    "{{resolve:secretsmanager:app/dev/db:SecretString:password}}",
  )
})

test("the CLI command reads the instance's run folder and quotes what it's given", () => {
  assert.equal(
    getValueCommand("/home/me/.aws/emulator/9481", "eu-west-1", "app/dev/db"),
    "AWS_CONFIG_FILE=/home/me/.aws/emulator/9481/config " +
      "AWS_SHARED_CREDENTIALS_FILE=/home/me/.aws/emulator/9481/emulator_credentials " +
      "AWS_CA_BUNDLE=/home/me/.aws/emulator/9481/ca.pem " +
      "AWS_REGION=eu-west-1 " +
      "aws secretsmanager get-secret-value --secret-id app/dev/db " +
      "--query SecretString --output text",
  )
  assert.match(
    getValueCommand("/home/my name/.aws/emulator/9481", "us-east-1", "it's"),
    /^AWS_CONFIG_FILE='\/home\/my name\/.*--secret-id 'it'\\''s' /,
  )
})

function secret(change: Partial<Secret>): Secret {
  return { name: "", arn: "", tags: [], rotationEnabled: false, ...change }
}

const db = secret({
  name: "app/dev/db",
  description: "Database credentials",
  tags: [{ key: "team", value: "Payments" }],
})
const old = secret({ name: "old/thing", deleted: "2026-12-10T00:00:00.000Z" })

test("a search's words are split on punctuation, in lower case", () => {
  assert.deepEqual(searchWords("  credsDatabase#892 / Dev "), ["credsdatabase", "892", "dev"])
})

test("a secret matches when every word is in its name, description or tags", () => {
  assert.equal(secretMatches(db, "dev db"), true)
  assert.equal(secretMatches(db, "CREDENTIALS"), true)
  assert.equal(secretMatches(db, "payments"), true)
  assert.equal(secretMatches(db, "team"), true)
  assert.equal(secretMatches(db, "prod db"), false)
  assert.equal(secretMatches(db, ""), true)
})

test("the list hides secrets scheduled for deletion only when asked", () => {
  assert.deepEqual(shownSecrets([db, old], "", true), [db, old])
  assert.deepEqual(shownSecrets([db, old], "", false), [db])
  assert.deepEqual(shownSecrets([db, old], "thing", true), [old])
})

test("a recovery window is 7 to 30 whole days", () => {
  assert.equal(recoveryWindowProblem("30"), undefined)
  assert.equal(recoveryWindowProblem("7"), undefined)
  for (const days of ["6", "31", "7.5", ""]) {
    assert.equal(recoveryWindowProblem(days), "The recovery window is 7 to 30 days.", days)
  }
})

test("a recovery window schedules secrets not yet scheduled, and skips the others", () => {
  const picked = [
    { name: "a", scheduled: false },
    { name: "b", scheduled: true },
  ]
  assert.deepEqual(deletionPlan(picked, { recoveryDays: 30 }), [
    { name: "a", deletion: { recoveryDays: 30 } },
  ])
  assert.deepEqual(deletionPlan(picked, { force: true }), [
    { name: "a", deletion: { force: true } },
    { name: "b", deletion: { force: true } },
  ])
})

test("deleting several reports each failure with its reason", () => {
  assert.equal(deletionFailures([{ name: "a" }, { name: "b" }]), undefined)
  assert.equal(
    deletionFailures([{ name: "a" }, { name: "b", error: "AccessDenied" }]),
    "1 of 2 deleted.\nb: AccessDenied",
  )
})

test("a rotation's schedule in words", () => {
  const off = { enabled: false }
  assert.equal(rotationSchedule(off), undefined)
  assert.equal(rotationSchedule({ ...off, afterDays: 1 }), "Every 1 day")
  assert.equal(
    rotationSchedule({ ...off, afterDays: 30, duration: "3h" }),
    "Every 30 days, within 3h",
  )
  assert.equal(rotationSchedule({ ...off, schedule: "rate(4 hours)" }), "rate(4 hours)")
})

test("a Lambda function's name comes from its ARN, with or without a qualifier", () => {
  const arn = "arn:aws:lambda:us-east-1:000000000000:function:rotate-db"
  assert.equal(lambdaFunctionName(arn), "rotate-db")
  assert.equal(lambdaFunctionName(`${arn}:live`), "rotate-db")
  assert.equal(lambdaFunctionName("arn:aws:sns:us-east-1:000000000000:topic"), undefined)
  assert.equal(lambdaFunctionName("rotate-db"), undefined)
})

test("the rotation form starts from the rotation, and needs a function and a schedule", () => {
  const form = rotationForm({ enabled: false })
  assert.deepEqual(form, {
    lambdaArn: "",
    scheduleKind: "days",
    days: "30",
    expression: "",
    duration: "",
    rotateImmediately: true,
  })
  assert.equal(rotationFormProblem(form), "Pick the function that rotates the secret.")
  const withFn = { ...form, lambdaArn: "arn:aws:lambda:us-east-1:0:function:f" }
  assert.equal(rotationFormProblem(withFn), undefined)
  assert.equal(rotationFormProblem({ ...withFn, days: "0" }), "Rotate every 1 to 1000 days.")
  const expression = { ...withFn, scheduleKind: "expression" as const }
  assert.match(rotationFormProblem(expression) ?? "", /rate\(\) or cron\(\)/)
  assert.equal(rotationFormProblem({ ...expression, expression: "rate(4 hours)" }), undefined)
  assert.equal(rotationForm({ enabled: true, schedule: "rate(1 day)" }).scheduleKind, "expression")
})

test("a valid form is what RotateSecret takes", () => {
  const form = {
    lambdaArn: "arn:fn",
    scheduleKind: "days" as const,
    days: "14",
    expression: "ignored",
    duration: " 2h ",
    rotateImmediately: false,
  }
  assert.deepEqual(rotationSetup(form), {
    lambdaArn: "arn:fn",
    afterDays: 14,
    duration: "2h",
    rotateImmediately: false,
  })
  assert.deepEqual(rotationSetup({ ...form, scheduleKind: "expression", duration: "" }), {
    lambdaArn: "arn:fn",
    schedule: "ignored",
    rotateImmediately: false,
  })
})

test("a running rotation is polled for a minute at most", () => {
  assert.deepEqual(rotationPolling(undefined, 5), { poll: false, timedOut: false })
  assert.deepEqual(rotationPolling(1000, 1000 + rotationWaitMs - 1), {
    poll: true,
    timedOut: false,
  })
  assert.deepEqual(rotationPolling(1000, 1000 + rotationWaitMs), { poll: false, timedOut: true })
})

test("GetRandomPassword needs a length of 1 to 4,096 and some kind of character", () => {
  const options = {
    length: 32,
    excludeCharacters: "",
    excludeNumbers: false,
    excludePunctuation: false,
    excludeUppercase: false,
    excludeLowercase: false,
    includeSpace: false,
    requireEachIncludedType: true,
  }
  assert.equal(passwordOptionsProblem(options), undefined)
  assert.equal(
    passwordOptionsProblem({ ...options, length: 0 }),
    "The length is 1 to 4,096 characters.",
  )
  assert.equal(
    passwordOptionsProblem({
      ...options,
      excludeNumbers: true,
      excludePunctuation: true,
      excludeUppercase: true,
      excludeLowercase: true,
    }),
    "Include at least one kind of character.",
  )
  assert.equal(
    passwordOptionsProblem({ ...options, length: 3 }),
    "At least one of each kind needs 4 characters or more.",
  )
  const anyKind = { ...options, length: 3, requireEachIncludedType: false }
  assert.equal(passwordOptionsProblem(anyKind), undefined)
})
