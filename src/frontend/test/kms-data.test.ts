// KMS keys and data as the console handles them (features/kms/kms-data.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import type { KmsKey } from "../src/api/kms/client.ts"
import {
  hasPublicKey,
  isBase64,
  keyMatches,
  keySpecs,
  pemFromDer,
  rotationPeriodProblem,
  usagesOf,
} from "../src/features/kms/kms-data.ts"

test("every spec of the model, each with the usages AWS allows", () => {
  assert.equal(keySpecs.length, 20)
  assert.deepEqual(usagesOf("HMAC_256"), ["GENERATE_VERIFY_MAC"])
  assert.deepEqual(usagesOf("ECC_NIST_P256"), ["SIGN_VERIFY", "KEY_AGREEMENT"])
  assert.deepEqual(usagesOf("NOPE"), [])
})

test("asymmetric keys have a public key; symmetric and HMAC keys don't", () => {
  assert.equal(hasPublicKey("RSA_2048"), true)
  assert.equal(hasPublicKey("ECC_NIST_P256"), true)
  assert.equal(hasPublicKey("SYMMETRIC_DEFAULT"), false)
  assert.equal(hasPublicKey("HMAC_384"), false)
})

test("a DER public key becomes PEM, 64 characters a line", () => {
  const der = "A".repeat(100)
  assert.equal(
    pemFromDer(der),
    `-----BEGIN PUBLIC KEY-----\n${"A".repeat(64)}\n${"A".repeat(36)}\n-----END PUBLIC KEY-----\n`,
  )
})

test("base64 is recognised, with or without padding and spaces", () => {
  assert.equal(isBase64("aGVsbG8="), true)
  assert.equal(isBase64("aGVs bG8="), true)
  assert.equal(isBase64("aGVsbG8"), true)
  assert.equal(isBase64("not base64!"), false)
  assert.equal(isBase64(""), false)
  assert.equal(isBase64("a"), false)
})

test("rotation periods are 90 to 2560 days", () => {
  assert.equal(rotationPeriodProblem("365"), undefined)
  assert.equal(rotationPeriodProblem("89"), "Between 90 and 2560 days.")
  assert.equal(rotationPeriodProblem("2561"), "Between 90 and 2560 days.")
  assert.equal(rotationPeriodProblem("90.5"), "Between 90 and 2560 days.")
})

test("the filter matches an alias, the ID, the ARN or the description", () => {
  const key: KmsKey = {
    id: "27ca5d17-6288",
    arn: "arn:aws:kms:us-east-1:000000000000:key/27ca5d17-6288",
    description: "Orders data",
    aliases: ["alias/orders"],
    spec: "SYMMETRIC_DEFAULT",
    usage: "ENCRYPT_DECRYPT",
    state: "Enabled",
    awsManaged: false,
  }
  assert.equal(keyMatches(key, "ORDERS"), true)
  assert.equal(keyMatches(key, "27ca"), true)
  assert.equal(keyMatches(key, "data"), true)
  assert.equal(keyMatches(key, "invoices"), false)
  assert.equal(keyMatches(key, ""), true)
})
