// KMS: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-frontend` tests them under plain Node.

import { base64ToText } from "../client.ts"
import type { Jsonified, KMS } from "../sdk"
import type { KmsAlias, KmsKey, KmsKeyDetails, Plaintext } from "./client"

/** A key's details, from DescribeKey's metadata. */
export function toKeyDetails(metadata: Jsonified<KMS.KeyMetadata>): KmsKeyDetails {
  return {
    id: metadata.KeyId ?? "",
    arn: metadata.Arn ?? "",
    description: metadata.Description || undefined,
    spec: metadata.KeySpec ?? "",
    usage: metadata.KeyUsage ?? "",
    state: metadata.KeyState ?? "",
    awsManaged: metadata.KeyManager === "AWS",
    created: metadata.CreationDate,
    origin: metadata.Origin ?? "",
    deletionDate: metadata.DeletionDate,
    encryptionAlgorithms: metadata.EncryptionAlgorithms ?? [],
    signingAlgorithms: metadata.SigningAlgorithms ?? [],
    macAlgorithms: metadata.MacAlgorithms ?? [],
  }
}

/** One alias, as ListAliases lists it. */
export function toAlias(a: Jsonified<KMS.AliasListEntry>): KmsAlias {
  return { name: a.AliasName ?? "", arn: a.AliasArn ?? "", keyId: a.TargetKeyId }
}

/** Each key with its aliases' names, sorted by its first alias (or its ID when it has none). */
export function keysWithAliases(details: KmsKeyDetails[], aliases: KmsAlias[]): KmsKey[] {
  const keys = details.map((d) => ({
    ...d,
    aliases: aliases.filter((a) => a.keyId === d.id).map((a) => a.name),
  }))
  const label = (k: KmsKey) => k.aliases[0] ?? k.id
  return keys.sort((a, b) => label(a).localeCompare(label(b)))
}

/** Decrypted plaintext, from Decrypt's base64: as text too when it's valid UTF-8. */
export function toPlaintext(base64: string): Plaintext {
  return { text: base64ToText(base64), base64: base64 }
}
