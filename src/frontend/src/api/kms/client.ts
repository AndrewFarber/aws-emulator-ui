// KMS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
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
async function listAllAliases(where: RegionParams, key?: string): Promise<KmsAlias[]> {
  const aliases: KmsAlias[] = []
  let marker: string | undefined
  do {
    const output = await sdkCall<KMS.ListAliasesRequest, KMS.ListAliasesResponse>(
      where,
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
  listKeys: async (where: RegionParams): Promise<KmsKey[]> => {
    const ids: string[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<KMS.ListKeysRequest, KMS.ListKeysResponse>(
        where,
        "kms",
        "ListKeys",
        { ...(marker ? { Marker: marker } : {}) },
      )
      for (const k of output.Keys ?? []) {
        if (k.KeyId) ids.push(k.KeyId)
      }
      marker = output.Truncated ? output.NextMarker : undefined
    } while (marker)
    const details = await Promise.all(ids.map((id) => kms.describeKey(where, id)))
    const aliases = await listAllAliases(where)
    return keysWithAliases(details, aliases)
  },

  /** A key's details; the key is its ID, ARN or alias name. */
  describeKey: async (where: RegionParams, key: string): Promise<KmsKeyDetails> => {
    const output = await sdkCall<KMS.DescribeKeyRequest, KMS.DescribeKeyResponse>(
      where,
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
  listAliases: (where: RegionParams, key: string) => listAllAliases(where, key),

  /** Creates a key and returns its ID. */
  createKey: async (
    where: RegionParams,
    key: { description?: string; spec: string; usage: string; tags: Pair[] },
  ): Promise<string> => {
    const output = await sdkCall<KMS.CreateKeyRequest, KMS.CreateKeyResponse>(
      where,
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

  updateDescription: (where: RegionParams, key: string, description: string) =>
    sdkCall<KMS.UpdateKeyDescriptionRequest, object>(where, "kms", "UpdateKeyDescription", {
      KeyId: key,
      Description: description,
    }),

  /** Decrypts symmetric ciphertext without naming its key; KMS finds it from the blob. */
  decryptAny: async (
    where: RegionParams,
    ciphertext: string,
    context?: Context,
  ): Promise<Decrypted> => {
    const output = await sdkCall<KMS.DecryptRequest, KMS.DecryptResponse>(where, "kms", "Decrypt", {
      CiphertextBlob: ciphertext.replace(/\s/g, ""),
      ...contextInput(context),
    })
    return { keyId: output.KeyId ?? "", plaintext: toPlaintext(output.Plaintext ?? "") }
  },

  /** Encrypts base64 plaintext with a key and an optional context; returns base64 ciphertext. */
  encryptBase64: async (
    where: RegionParams,
    key: string,
    plaintext: string,
    context?: Context,
  ): Promise<string> => {
    const output = await sdkCall<KMS.EncryptRequest, KMS.EncryptResponse>(where, "kms", "Encrypt", {
      KeyId: key,
      Plaintext: plaintext.replace(/\s/g, ""),
      ...contextInput(context),
    })
    return output.CiphertextBlob ?? ""
  },

  /** A 256-bit data key: its plaintext and its copy encrypted under the key. */
  generateDataKey: async (
    where: RegionParams,
    key: string,
    context?: Context,
  ): Promise<DataKey> => {
    const output = await sdkCall<KMS.GenerateDataKeyRequest, KMS.GenerateDataKeyResponse>(
      where,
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
  generateRandom: async (where: RegionParams, bytes: number): Promise<string> => {
    const output = await sdkCall<KMS.GenerateRandomRequest, KMS.GenerateRandomResponse>(
      where,
      "kms",
      "GenerateRandom",
      { NumberOfBytes: bytes },
    )
    return output.Plaintext ?? ""
  },

  /** An asymmetric key's public key, DER as base64. */
  publicKey: async (where: RegionParams, key: string): Promise<string> => {
    const output = await sdkCall<KMS.GetPublicKeyRequest, KMS.GetPublicKeyResponse>(
      where,
      "kms",
      "GetPublicKey",
      { KeyId: key },
    )
    return output.PublicKey ?? ""
  },

  rotation: async (where: RegionParams, key: string): Promise<KeyRotation> => {
    const output = await sdkCall<KMS.GetKeyRotationStatusRequest, KMS.GetKeyRotationStatusResponse>(
      where,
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

  enableRotation: (where: RegionParams, key: string, days: number) =>
    sdkCall<KMS.EnableKeyRotationRequest, object>(where, "kms", "EnableKeyRotation", {
      KeyId: key,
      RotationPeriodInDays: days,
    }),

  disableRotation: (where: RegionParams, key: string) =>
    sdkCall<KMS.DisableKeyRotationRequest, object>(where, "kms", "DisableKeyRotation", {
      KeyId: key,
    }),

  rotateNow: (where: RegionParams, key: string) =>
    sdkCall<KMS.RotateKeyOnDemandRequest, KMS.RotateKeyOnDemandResponse>(
      where,
      "kms",
      "RotateKeyOnDemand",
      { KeyId: key },
    ),

  /** The key's past rotations, newest first. */
  rotations: async (where: RegionParams, key: string): Promise<KeyMaterial[]> => {
    const output = await sdkCall<KMS.ListKeyRotationsRequest, KMS.ListKeyRotationsResponse>(
      where,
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

  lastUsage: async (where: RegionParams, key: string): Promise<KeyLastUsage> => {
    const output = await sdkCall<KMS.GetKeyLastUsageRequest, KMS.GetKeyLastUsageResponse>(
      where,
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
  policy: async (where: RegionParams, key: string): Promise<string> => {
    const output = await sdkCall<KMS.GetKeyPolicyRequest, KMS.GetKeyPolicyResponse>(
      where,
      "kms",
      "GetKeyPolicy",
      { KeyId: key, PolicyName: "default" },
    )
    return output.Policy ?? ""
  },

  putPolicy: (where: RegionParams, key: string, policy: string) =>
    sdkCall<KMS.PutKeyPolicyRequest, object>(where, "kms", "PutKeyPolicy", {
      KeyId: key,
      PolicyName: "default",
      Policy: policy,
    }),

  tags: async (where: RegionParams, key: string): Promise<Pair[]> => {
    const output = await sdkCall<KMS.ListResourceTagsRequest, KMS.ListResourceTagsResponse>(
      where,
      "kms",
      "ListResourceTags",
      { KeyId: key },
    )
    return (output.Tags ?? []).map((t) => ({ key: t.TagKey ?? "", value: t.TagValue ?? "" }))
  },

  /** Replaces a key's tags: removes the keys that went, then sets the rest. */
  saveTags: async (where: RegionParams, key: string, saved: Pair[], next: Pair[]) => {
    const kept = new Set(next.map((t) => t.key.trim()))
    const removed = saved.map((t) => t.key).filter((k) => !kept.has(k))
    if (removed.length > 0) {
      await sdkCall<KMS.UntagResourceRequest, object>(where, "kms", "UntagResource", {
        KeyId: key,
        TagKeys: removed,
      })
    }
    if (next.length > 0) {
      await sdkCall<KMS.TagResourceRequest, object>(where, "kms", "TagResource", {
        KeyId: key,
        Tags: next.map((t) => ({ TagKey: t.key.trim(), TagValue: t.value })),
      })
    }
  },

  /** Names a key; the name gets the alias/ prefix AWS requires when it lacks one. */
  createAlias: (where: RegionParams, key: string, alias: string) =>
    sdkCall<KMS.CreateAliasRequest, object>(where, "kms", "CreateAlias", {
      AliasName: alias.startsWith("alias/") ? alias : `alias/${alias}`,
      TargetKeyId: key,
    }),

  deleteAlias: (where: RegionParams, alias: string) =>
    sdkCall<KMS.DeleteAliasRequest, object>(where, "kms", "DeleteAlias", { AliasName: alias }),

  enableKey: (where: RegionParams, key: string) =>
    sdkCall<KMS.EnableKeyRequest, object>(where, "kms", "EnableKey", { KeyId: key }),

  disableKey: (where: RegionParams, key: string) =>
    sdkCall<KMS.DisableKeyRequest, object>(where, "kms", "DisableKey", { KeyId: key }),

  /** Schedules a key's deletion after a waiting period of 7 to 30 days. */
  scheduleDeletion: (where: RegionParams, key: string, days: number) =>
    sdkCall<KMS.ScheduleKeyDeletionRequest, KMS.ScheduleKeyDeletionResponse>(
      where,
      "kms",
      "ScheduleKeyDeletion",
      { KeyId: key, PendingWindowInDays: days },
    ),

  /** Cancels a scheduled deletion. AWS leaves the key disabled afterwards. */
  cancelDeletion: (where: RegionParams, key: string) =>
    sdkCall<KMS.CancelKeyDeletionRequest, KMS.CancelKeyDeletionResponse>(
      where,
      "kms",
      "CancelKeyDeletion",
      { KeyId: key },
    ),

  /** Encrypts text and returns the ciphertext as base64. No algorithm means the default. */
  encrypt: async (
    where: RegionParams,
    key: string,
    text: string,
    algorithm: string,
  ): Promise<string> => {
    const output = await sdkCall<KMS.EncryptRequest, KMS.EncryptResponse>(where, "kms", "Encrypt", {
      KeyId: key,
      Plaintext: textToBase64(text),
      ...(algorithm ? { EncryptionAlgorithm: algorithm as KMS.EncryptionAlgorithmSpec } : {}),
    })
    return output.CiphertextBlob ?? ""
  },

  /** Decrypts base64 ciphertext made with this key. No algorithm means the default. */
  decrypt: async (
    where: RegionParams,
    key: string,
    ciphertext: string,
    algorithm: string,
  ): Promise<Plaintext> => {
    const output = await sdkCall<KMS.DecryptRequest, KMS.DecryptResponse>(where, "kms", "Decrypt", {
      KeyId: key,
      CiphertextBlob: ciphertext.trim(),
      ...(algorithm ? { EncryptionAlgorithm: algorithm as KMS.EncryptionAlgorithmSpec } : {}),
    })
    return toPlaintext(output.Plaintext ?? "")
  },

  /** Signs text and returns the signature as base64. */
  sign: async (
    where: RegionParams,
    key: string,
    text: string,
    algorithm: string,
  ): Promise<string> => {
    const output = await sdkCall<KMS.SignRequest, KMS.SignResponse>(where, "kms", "Sign", {
      KeyId: key,
      Message: textToBase64(text),
      MessageType: "RAW",
      SigningAlgorithm: algorithm as KMS.SigningAlgorithmSpec,
    })
    return output.Signature ?? ""
  },

  /** Whether a base64 signature matches the text. */
  verify: async (
    where: RegionParams,
    key: string,
    check: { text: string; signature: string; algorithm: string },
  ): Promise<boolean> => {
    try {
      const output = await sdkCall<KMS.VerifyRequest, KMS.VerifyResponse>(where, "kms", "Verify", {
        KeyId: key,
        Message: textToBase64(check.text),
        MessageType: "RAW",
        Signature: check.signature.trim(),
        SigningAlgorithm: check.algorithm as KMS.SigningAlgorithmSpec,
      })
      return output.SignatureValid ?? false
    } catch (err) {
      // AWS answers a signature that doesn't match with this error, not with false.
      if (hasCode(err, "KMSInvalidSignatureException")) return false
      throw err
    }
  },

  /** Computes text's HMAC and returns it as base64. */
  generateMac: async (
    where: RegionParams,
    key: string,
    text: string,
    algorithm: string,
  ): Promise<string> => {
    const output = await sdkCall<KMS.GenerateMacRequest, KMS.GenerateMacResponse>(
      where,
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
    where: RegionParams,
    key: string,
    check: { text: string; mac: string; algorithm: string },
  ): Promise<boolean> => {
    try {
      const output = await sdkCall<KMS.VerifyMacRequest, KMS.VerifyMacResponse>(
        where,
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
