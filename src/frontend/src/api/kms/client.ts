// KMS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { hasCode, sdkCall, textToBase64 } from "../client"
import type { KMS } from "../sdk"
import { keysWithAliases, toAlias, toKeyDetails, toPlaintext } from "./map"

/** The key specs the create-key dialog offers, and the usages AWS allows for each. */
export const keyUsagesBySpec = {
  SYMMETRIC_DEFAULT: ["ENCRYPT_DECRYPT"],
  RSA_2048: ["ENCRYPT_DECRYPT", "SIGN_VERIFY"],
  ECC_NIST_P256: ["SIGN_VERIFY"],
  HMAC_256: ["GENERATE_VERIFY_MAC"],
} as const

export type KeySpec = keyof typeof keyUsagesBySpec

export type KeyUsage = "ENCRYPT_DECRYPT" | "SIGN_VERIFY" | "GENERATE_VERIFY_MAC"

/** A key, as the list shows it. */
export type KmsKey = {
  id: string
  arn: string
  /** Alias names, such as alias/app; empty when the key has none. */
  aliases: string[]
  description?: string
  spec: string
  usage: string
  /** Enabled, Disabled, PendingDeletion, PendingImport, Unavailable, … */
  state: string
  /** Whether AWS manages the key (such as aws/secretsmanager), so it can't be changed. */
  awsManaged: boolean
  created?: string
}

/** A key's details, from DescribeKey. */
export type KmsKeyDetails = Omit<KmsKey, "aliases"> & {
  origin: string
  /** When the key is deleted; set while it's pending deletion. */
  deletionDate?: string
  encryptionAlgorithms: string[]
  signingAlgorithms: string[]
  macAlgorithms: string[]
}

/** An alias, which names one key. */
export type KmsAlias = { name: string; arn: string; keyId?: string }

/** Decrypted plaintext: as text when it's valid UTF-8, and always as base64. */
export type Plaintext = { text?: string; base64: string }

/** Every alias, or only one key's, following the list's pages. */
async function listAllAliases(instance: string, key?: string): Promise<KmsAlias[]> {
  const aliases: KmsAlias[] = []
  let marker: string | undefined
  do {
    const output = await sdkCall<KMS.ListAliasesRequest, KMS.ListAliasesResponse>(
      instance,
      "kms",
      "ListAliases",
      { ...(key ? { KeyId: key } : {}), ...(marker ? { Marker: marker } : {}) },
    )
    for (const a of output.Aliases ?? []) {
      aliases.push(toAlias(a))
    }
    marker = output.Truncated ? output.NextMarker : undefined
  } while (marker)
  return aliases.sort((a, b) => a.name.localeCompare(b.name))
}

export const kms = {
  /** Every key with its details and aliases, by alias (or ID when it has none). */
  listKeys: async (instance: string): Promise<KmsKey[]> => {
    const ids: string[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<KMS.ListKeysRequest, KMS.ListKeysResponse>(
        instance,
        "kms",
        "ListKeys",
        { ...(marker ? { Marker: marker } : {}) },
      )
      for (const k of output.Keys ?? []) {
        if (k.KeyId) ids.push(k.KeyId)
      }
      marker = output.Truncated ? output.NextMarker : undefined
    } while (marker)
    const details = await Promise.all(ids.map((id) => kms.describeKey(instance, id)))
    const aliases = await listAllAliases(instance)
    return keysWithAliases(details, aliases)
  },

  /** A key's details; the key is its ID, ARN or alias name. */
  describeKey: async (instance: string, key: string): Promise<KmsKeyDetails> => {
    const output = await sdkCall<KMS.DescribeKeyRequest, KMS.DescribeKeyResponse>(
      instance,
      "kms",
      "DescribeKey",
      { KeyId: key },
    )
    if (!output.KeyMetadata) {
      throw new Error(`DescribeKey returned no metadata for ${key}`)
    }
    return toKeyDetails(output.KeyMetadata)
  },

  /** One key's aliases. */
  listAliases: (instance: string, key: string) => listAllAliases(instance, key),

  /** Creates a key and returns its ID. */
  createKey: async (
    instance: string,
    key: { description?: string; spec: KeySpec; usage: KeyUsage },
  ): Promise<string> => {
    const output = await sdkCall<KMS.CreateKeyRequest, KMS.CreateKeyResponse>(
      instance,
      "kms",
      "CreateKey",
      {
        KeySpec: key.spec,
        KeyUsage: key.usage,
        ...(key.description ? { Description: key.description } : {}),
      },
    )
    return output.KeyMetadata?.KeyId ?? ""
  },

  /** Names a key; the name gets the alias/ prefix AWS requires when it lacks one. */
  createAlias: (instance: string, key: string, alias: string) =>
    sdkCall<KMS.CreateAliasRequest, object>(instance, "kms", "CreateAlias", {
      AliasName: alias.startsWith("alias/") ? alias : `alias/${alias}`,
      TargetKeyId: key,
    }),

  deleteAlias: (instance: string, alias: string) =>
    sdkCall<KMS.DeleteAliasRequest, object>(instance, "kms", "DeleteAlias", { AliasName: alias }),

  enableKey: (instance: string, key: string) =>
    sdkCall<KMS.EnableKeyRequest, object>(instance, "kms", "EnableKey", { KeyId: key }),

  disableKey: (instance: string, key: string) =>
    sdkCall<KMS.DisableKeyRequest, object>(instance, "kms", "DisableKey", { KeyId: key }),

  /** Schedules a key's deletion after a waiting period of 7 to 30 days. */
  scheduleDeletion: (instance: string, key: string, days: number) =>
    sdkCall<KMS.ScheduleKeyDeletionRequest, KMS.ScheduleKeyDeletionResponse>(
      instance,
      "kms",
      "ScheduleKeyDeletion",
      { KeyId: key, PendingWindowInDays: days },
    ),

  /** Cancels a scheduled deletion. AWS leaves the key disabled afterwards. */
  cancelDeletion: (instance: string, key: string) =>
    sdkCall<KMS.CancelKeyDeletionRequest, KMS.CancelKeyDeletionResponse>(
      instance,
      "kms",
      "CancelKeyDeletion",
      { KeyId: key },
    ),

  /** Encrypts text and returns the ciphertext as base64. No algorithm means the default. */
  encrypt: async (
    instance: string,
    key: string,
    text: string,
    algorithm: string,
  ): Promise<string> => {
    const output = await sdkCall<KMS.EncryptRequest, KMS.EncryptResponse>(
      instance,
      "kms",
      "Encrypt",
      {
        KeyId: key,
        Plaintext: textToBase64(text),
        ...(algorithm ? { EncryptionAlgorithm: algorithm as KMS.EncryptionAlgorithmSpec } : {}),
      },
    )
    return output.CiphertextBlob ?? ""
  },

  /** Decrypts base64 ciphertext made with this key. No algorithm means the default. */
  decrypt: async (
    instance: string,
    key: string,
    ciphertext: string,
    algorithm: string,
  ): Promise<Plaintext> => {
    const output = await sdkCall<KMS.DecryptRequest, KMS.DecryptResponse>(
      instance,
      "kms",
      "Decrypt",
      {
        KeyId: key,
        CiphertextBlob: ciphertext.trim(),
        ...(algorithm ? { EncryptionAlgorithm: algorithm as KMS.EncryptionAlgorithmSpec } : {}),
      },
    )
    return toPlaintext(output.Plaintext ?? "")
  },

  /** Signs text and returns the signature as base64. */
  sign: async (instance: string, key: string, text: string, algorithm: string): Promise<string> => {
    const output = await sdkCall<KMS.SignRequest, KMS.SignResponse>(instance, "kms", "Sign", {
      KeyId: key,
      Message: textToBase64(text),
      MessageType: "RAW",
      SigningAlgorithm: algorithm as KMS.SigningAlgorithmSpec,
    })
    return output.Signature ?? ""
  },

  /** Whether a base64 signature matches the text. */
  verify: async (
    instance: string,
    key: string,
    check: { text: string; signature: string; algorithm: string },
  ): Promise<boolean> => {
    try {
      const output = await sdkCall<KMS.VerifyRequest, KMS.VerifyResponse>(
        instance,
        "kms",
        "Verify",
        {
          KeyId: key,
          Message: textToBase64(check.text),
          MessageType: "RAW",
          Signature: check.signature.trim(),
          SigningAlgorithm: check.algorithm as KMS.SigningAlgorithmSpec,
        },
      )
      return output.SignatureValid ?? false
    } catch (err) {
      // AWS answers a signature that doesn't match with this error, not with false.
      if (hasCode(err, "KMSInvalidSignatureException")) return false
      throw err
    }
  },

  /** Computes text's HMAC and returns it as base64. */
  generateMac: async (
    instance: string,
    key: string,
    text: string,
    algorithm: string,
  ): Promise<string> => {
    const output = await sdkCall<KMS.GenerateMacRequest, KMS.GenerateMacResponse>(
      instance,
      "kms",
      "GenerateMac",
      {
        KeyId: key,
        Message: textToBase64(text),
        MacAlgorithm: algorithm as KMS.MacAlgorithmSpec,
      },
    )
    return output.Mac ?? ""
  },

  /** Whether a base64 HMAC matches the text. */
  verifyMac: async (
    instance: string,
    key: string,
    check: { text: string; mac: string; algorithm: string },
  ): Promise<boolean> => {
    try {
      const output = await sdkCall<KMS.VerifyMacRequest, KMS.VerifyMacResponse>(
        instance,
        "kms",
        "VerifyMac",
        {
          KeyId: key,
          Message: textToBase64(check.text),
          Mac: check.mac.trim(),
          MacAlgorithm: check.algorithm as KMS.MacAlgorithmSpec,
        },
      )
      return output.MacValid ?? false
    } catch (err) {
      // AWS answers a MAC that doesn't match with this error, not with false.
      if (hasCode(err, "KMSInvalidMacException")) return false
      throw err
    }
  },
}
