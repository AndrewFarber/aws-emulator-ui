// KMS's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { KmsKeyDetails } from "../src/api/kms/client.ts"
import { keysWithAliases, toAlias, toKeyDetails, toPlaintext } from "../src/api/kms/map.ts"
import type { Jsonified, KMS } from "../src/api/sdk.ts"

const keyId = "1234abcd-12ab-34cd-56ef-1234567890ab"
const keyArn = `arn:aws:kms:us-east-1:000000000000:key/${keyId}`

test("a key's details come from its metadata", () => {
  const metadata: Jsonified<KMS.KeyMetadata> = {
    KeyId: keyId,
    Arn: keyArn,
    CreationDate: "2026-12-17T10:00:00.000Z",
    Enabled: false,
    Description: "Orders key",
    KeyUsage: "ENCRYPT_DECRYPT",
    KeyState: "PendingDeletion",
    DeletionDate: "2026-12-24T10:00:00.000Z",
    Origin: "AWS_KMS",
    KeyManager: "CUSTOMER",
    KeySpec: "SYMMETRIC_DEFAULT",
    EncryptionAlgorithms: ["SYMMETRIC_DEFAULT"],
  }
  assert.deepEqual(toKeyDetails(metadata), {
    id: keyId,
    arn: keyArn,
    description: "Orders key",
    spec: "SYMMETRIC_DEFAULT",
    usage: "ENCRYPT_DECRYPT",
    state: "PendingDeletion",
    awsManaged: false,
    created: "2026-12-17T10:00:00.000Z",
    origin: "AWS_KMS",
    deletionDate: "2026-12-24T10:00:00.000Z",
    encryptionAlgorithms: ["SYMMETRIC_DEFAULT"],
    signingAlgorithms: [],
    macAlgorithms: [],
  })
})

test("an AWS managed key with an empty description has none", () => {
  const details = toKeyDetails({ KeyId: keyId, KeyManager: "AWS", Description: "" })
  assert.equal(details.awsManaged, true)
  assert.equal(details.description, undefined)
  assert.equal(details.created, undefined)
  assert.equal(details.spec, "")
})

test("an alias keeps its name, ARN and key; one naming no key has none", () => {
  const alias: Jsonified<KMS.AliasListEntry> = {
    AliasName: "alias/orders",
    AliasArn: "arn:aws:kms:us-east-1:000000000000:alias/orders",
    TargetKeyId: keyId,
  }
  assert.deepEqual(toAlias(alias), {
    name: "alias/orders",
    arn: "arn:aws:kms:us-east-1:000000000000:alias/orders",
    keyId,
  })
  assert.deepEqual(toAlias({}), { name: "", arn: "", keyId: undefined })
})

test("keys get their aliases and sort by first alias, or ID without one", () => {
  const details = (id: string): KmsKeyDetails => ({
    id,
    arn: `arn:aws:kms:us-east-1:000000000000:key/${id}`,
    spec: "SYMMETRIC_DEFAULT",
    usage: "ENCRYPT_DECRYPT",
    state: "Enabled",
    awsManaged: false,
    origin: "AWS_KMS",
    encryptionAlgorithms: [],
    signingAlgorithms: [],
    macAlgorithms: [],
  })
  const keys = keysWithAliases(
    [details("b-key"), details("c-key"), details("z-key")],
    [
      { name: "alias/zebra", arn: "", keyId: "b-key" },
      { name: "alias/apple", arn: "", keyId: "z-key" },
      { name: "alias/unused", arn: "" },
    ],
  )
  assert.deepEqual(
    keys.map((k) => [k.id, k.aliases]),
    [
      ["z-key", ["alias/apple"]],
      ["b-key", ["alias/zebra"]],
      ["c-key", []],
    ],
  )
})

test("plaintext is text when it's UTF-8, and always base64", () => {
  assert.deepEqual(toPlaintext("aGVsbG8="), { text: "hello", base64: "aGVsbG8=" })
  assert.deepEqual(toPlaintext("/w=="), { text: undefined, base64: "/w==" })
})
