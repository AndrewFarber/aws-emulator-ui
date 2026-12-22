// KMS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { Pair } from "@/components/pairs"
import { hasCode, sdkCall, textToBase64 } from "../client"
import type { KMS } from "../sdk"
import { keysWithAliases, toAlias, toKeyDetails, toPlaintext } from "./map"

/** An encryption context: pairs that must match again on Decrypt. */
type Context = Record<string, string>

/** The context input, when there is one. */
function contextInput(context: Context | undefined) {
  return context && Object.keys(context).length > 0 ? { EncryptionContext: context } : {}
}

/** A key's automatic rotation, from GetKeyRotationStatus. */
export type KeyRotation = { enabled: boolean; periodDays?: number; next?: string }

/** One key material of a key, from ListKeyRotations. */
export type KeyMaterial = { id: string; state?: string; date?: string; type?: string }

/** When a key was last used, from GetKeyLastUsage; operation unset when never. */
export type KeyLastUsage = { operation?: string; at?: string; trackingSince?: string }

/** A ciphertext decrypted without naming its key: the key KMS found, and the plaintext. */
export type Decrypted = { keyId: string; plaintext: Plaintext }

/** A data key: its plaintext and its encrypted copy, both base64, and the key that made it. */
export type DataKey = { plaintext: string; ciphertext: string; keyId: string }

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
    key: { description?: string; spec: string; usage: string; tags: Pair[] },
  ): Promise<string> => {
    const output = await sdkCall<KMS.CreateKeyRequest, KMS.CreateKeyResponse>(
      instance,
      "kms",
      "CreateKey",
      {
        KeySpec: key.spec as KMS.KeySpec,
        KeyUsage: key.usage as KMS.KeyUsageType,
        ...(key.description ? { Description: key.description } : {}),
        ...(key.tags.length > 0
          ? { Tags: key.tags.map((t) => ({ TagKey: t.key.trim(), TagValue: t.value })) }
          : {}),
      },
    )
    return output.KeyMetadata?.KeyId ?? ""
  },

  updateDescription: (instance: string, key: string, description: string) =>
    sdkCall<KMS.UpdateKeyDescriptionRequest, object>(instance, "kms", "UpdateKeyDescription", {
      KeyId: key,
      Description: description,
    }),

  /** Decrypts symmetric ciphertext without naming its key; KMS finds it from the blob. */
  decryptAny: async (
    instance: string,
    ciphertext: string,
    context?: Context,
  ): Promise<Decrypted> => {
    const output = await sdkCall<KMS.DecryptRequest, KMS.DecryptResponse>(
      instance,
      "kms",
      "Decrypt",
      { CiphertextBlob: ciphertext.replace(/\s/g, ""), ...contextInput(context) },
    )
    return { keyId: output.KeyId ?? "", plaintext: toPlaintext(output.Plaintext ?? "") }
  },

  /** Encrypts base64 plaintext with a key and an optional context; returns base64 ciphertext. */
  encryptBase64: async (
    instance: string,
    key: string,
    plaintext: string,
    context?: Context,
  ): Promise<string> => {
    const output = await sdkCall<KMS.EncryptRequest, KMS.EncryptResponse>(
      instance,
      "kms",
      "Encrypt",
      { KeyId: key, Plaintext: plaintext.replace(/\s/g, ""), ...contextInput(context) },
    )
    return output.CiphertextBlob ?? ""
  },

  /** A 256-bit data key: its plaintext and its copy encrypted under the key. */
  generateDataKey: async (instance: string, key: string, context?: Context): Promise<DataKey> => {
    const output = await sdkCall<KMS.GenerateDataKeyRequest, KMS.GenerateDataKeyResponse>(
      instance,
      "kms",
      "GenerateDataKey",
      { KeyId: key, KeySpec: "AES_256", ...contextInput(context) },
    )
    return {
      plaintext: output.Plaintext ?? "",
      ciphertext: output.CiphertextBlob ?? "",
      keyId: output.KeyId ?? "",
    }
  },

  /** Random bytes, as base64. */
  generateRandom: async (instance: string, bytes: number): Promise<string> => {
    const output = await sdkCall<KMS.GenerateRandomRequest, KMS.GenerateRandomResponse>(
      instance,
      "kms",
      "GenerateRandom",
      { NumberOfBytes: bytes },
    )
    return output.Plaintext ?? ""
  },

  /** An asymmetric key's public key, DER as base64. */
  publicKey: async (instance: string, key: string): Promise<string> => {
    const output = await sdkCall<KMS.GetPublicKeyRequest, KMS.GetPublicKeyResponse>(
      instance,
      "kms",
      "GetPublicKey",
      { KeyId: key },
    )
    return output.PublicKey ?? ""
  },

  rotation: async (instance: string, key: string): Promise<KeyRotation> => {
    const output = await sdkCall<KMS.GetKeyRotationStatusRequest, KMS.GetKeyRotationStatusResponse>(
      instance,
      "kms",
      "GetKeyRotationStatus",
      { KeyId: key },
    )
    return {
      enabled: output.KeyRotationEnabled ?? false,
      periodDays: output.RotationPeriodInDays,
      next: output.NextRotationDate,
    }
  },

  enableRotation: (instance: string, key: string, days: number) =>
    sdkCall<KMS.EnableKeyRotationRequest, object>(instance, "kms", "EnableKeyRotation", {
      KeyId: key,
      RotationPeriodInDays: days,
    }),

  disableRotation: (instance: string, key: string) =>
    sdkCall<KMS.DisableKeyRotationRequest, object>(instance, "kms", "DisableKeyRotation", {
      KeyId: key,
    }),

  rotateNow: (instance: string, key: string) =>
    sdkCall<KMS.RotateKeyOnDemandRequest, KMS.RotateKeyOnDemandResponse>(
      instance,
      "kms",
      "RotateKeyOnDemand",
      { KeyId: key },
    ),

  /** The key's past rotations, newest first. */
  rotations: async (instance: string, key: string): Promise<KeyMaterial[]> => {
    const output = await sdkCall<KMS.ListKeyRotationsRequest, KMS.ListKeyRotationsResponse>(
      instance,
      "kms",
      "ListKeyRotations",
      { KeyId: key },
    )
    const materials = (output.Rotations ?? []).map((r) => ({
      id: r.KeyMaterialId ?? "",
      state: r.KeyMaterialState,
      date: r.RotationDate,
      type: r.RotationType,
    }))
    return materials.reverse()
  },

  lastUsage: async (instance: string, key: string): Promise<KeyLastUsage> => {
    const output = await sdkCall<KMS.GetKeyLastUsageRequest, KMS.GetKeyLastUsageResponse>(
      instance,
      "kms",
      "GetKeyLastUsage",
      { KeyId: key },
    )
    return {
      operation: output.KeyLastUsage?.Operation,
      at: output.KeyLastUsage?.Timestamp,
      trackingSince: output.TrackingStartDate,
    }
  },

  /** The key's policy (its one policy, named default), as JSON. */
  policy: async (instance: string, key: string): Promise<string> => {
    const output = await sdkCall<KMS.GetKeyPolicyRequest, KMS.GetKeyPolicyResponse>(
      instance,
      "kms",
      "GetKeyPolicy",
      { KeyId: key, PolicyName: "default" },
    )
    return output.Policy ?? ""
  },

  putPolicy: (instance: string, key: string, policy: string) =>
    sdkCall<KMS.PutKeyPolicyRequest, object>(instance, "kms", "PutKeyPolicy", {
      KeyId: key,
      PolicyName: "default",
      Policy: policy,
    }),

  tags: async (instance: string, key: string): Promise<Pair[]> => {
    const output = await sdkCall<KMS.ListResourceTagsRequest, KMS.ListResourceTagsResponse>(
      instance,
      "kms",
      "ListResourceTags",
      { KeyId: key },
    )
    return (output.Tags ?? []).map((t) => ({ key: t.TagKey ?? "", value: t.TagValue ?? "" }))
  },

  /** Replaces a key's tags: removes the keys that went, then sets the rest. */
  saveTags: async (instance: string, key: string, saved: Pair[], next: Pair[]) => {
    const kept = new Set(next.map((t) => t.key.trim()))
    const removed = saved.map((t) => t.key).filter((k) => !kept.has(k))
    if (removed.length > 0) {
      await sdkCall<KMS.UntagResourceRequest, object>(instance, "kms", "UntagResource", {
        KeyId: key,
        TagKeys: removed,
      })
    }
    if (next.length > 0) {
      await sdkCall<KMS.TagResourceRequest, object>(instance, "kms", "TagResource", {
        KeyId: key,
        Tags: next.map((t) => ({ TagKey: t.key.trim(), TagValue: t.value })),
      })
    }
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
