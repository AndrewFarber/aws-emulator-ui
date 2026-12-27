// Shell lines a person pastes (src/lib/shell.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import { exportLine, runFolderEnv, shellQuote } from "../src/lib/shell.ts"

test("a plain word stays as it is; anything else is single-quoted", () => {
  assert.equal(shellQuote("/home/me/.aws/emulator/9297"), "/home/me/.aws/emulator/9297")
  assert.equal(shellQuote("https://127.0.0.1:9297"), "https://127.0.0.1:9297")
  assert.equal(shellQuote("/home/my name/x"), "'/home/my name/x'")
  assert.equal(shellQuote("it's"), `'it'\\''s'`)
  assert.equal(shellQuote("$HOME"), "'$HOME'")
  assert.equal(shellQuote("~/x"), "'~/x'")
  assert.equal(shellQuote(""), "''")
})

test("an export line quotes its value", () => {
  assert.equal(exportLine("AWS_REGION", "us-east-1"), "export AWS_REGION=us-east-1")
  assert.equal(exportLine("PGPASSWORD", "a b"), "export PGPASSWORD='a b'")
})

test("the run folder's variables point the AWS CLI at the instance in the chosen region, quoted", () => {
  assert.deepEqual(runFolderEnv("/home/my name/.aws/emulator/9297", "eu-west-1"), [
    "AWS_CONFIG_FILE='/home/my name/.aws/emulator/9297/config'",
    "AWS_SHARED_CREDENTIALS_FILE='/home/my name/.aws/emulator/9297/emulator_credentials'",
    // A container's config names its CA by a path inside the container; this wins over it.
    "AWS_CA_BUNDLE='/home/my name/.aws/emulator/9297/ca.pem'",
    // The run folder's config names us-east-1; the chosen region wins over it.
    "AWS_REGION=eu-west-1",
  ])
})
