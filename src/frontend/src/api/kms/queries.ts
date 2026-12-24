// KMS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { useChange } from "../queries"
import { kms } from "./client"

const kmsKeys = {
  all: (where: RegionParams) => ["kms", where] as const,
  keys: (where: RegionParams) => ["kms", where, "keys"] as const,
  key: (where: RegionParams, key: string) => ["kms", where, "key", key] as const,
  aliases: (where: RegionParams, key: string) => ["kms", where, "aliases", key] as const,
}

/** Every key with its details and aliases. */
export function useKmsKeys(where: RegionParams) {
  return useQuery({
    queryKey: kmsKeys.keys(where),
    queryFn: () => kms.listKeys(where),
  })
}

export function useKmsKey(where: RegionParams, key: string) {
  return useQuery({
    queryKey: kmsKeys.key(where, key),
    queryFn: () => kms.describeKey(where, key),
  })
}

export function useKmsKeyAliases(where: RegionParams, key: string) {
  return useQuery({
    queryKey: kmsKeys.aliases(where, key),
    queryFn: () => kms.listAliases(where, key),
  })
}

/**
 * Creates a key and, when given one, its alias. Returns the key's ID, and
 * the alias's error when only the alias failed, since the key exists anyway.
 */
export function useCreateKmsKey(where: RegionParams) {
  return useChange(
    async (key: {
      description?: string
      spec: string
      usage: string
      tags: Pair[]
      alias?: string
    }) => {
      const id = await kms.createKey(where, key)
      if (!key.alias) return { id }
      try {
        await kms.createAlias(where, id, key.alias)
      } catch (aliasError) {
        return { id, aliasError }
      }
      return { id }
    },
    kmsKeys.all(where),
  )
}

export function useCreateKmsAlias(where: RegionParams, key: string) {
  return useChange((alias: string) => kms.createAlias(where, key, alias), kmsKeys.all(where))
}

export function useDeleteKmsAlias(where: RegionParams) {
  return useChange((alias: string) => kms.deleteAlias(where, alias), kmsKeys.all(where))
}

export function useEnableKmsKey(where: RegionParams) {
  return useChange((key: string) => kms.enableKey(where, key), kmsKeys.all(where))
}

export function useDisableKmsKey(where: RegionParams) {
  return useChange((key: string) => kms.disableKey(where, key), kmsKeys.all(where))
}

export function useScheduleKmsKeyDeletion(where: RegionParams) {
  return useChange(
    ({ key, days }: { key: string; days: number }) => kms.scheduleDeletion(where, key, days),
    kmsKeys.all(where),
  )
}

export function useCancelKmsKeyDeletion(where: RegionParams) {
  return useChange((key: string) => kms.cancelDeletion(where, key), kmsKeys.all(where))
}

// Trying a key changes nothing in it, so these mutations refresh nothing.

export function useKmsEncrypt(where: RegionParams, key: string) {
  return useMutation({
    mutationFn: ({ text, algorithm }: { text: string; algorithm: string }) =>
      kms.encrypt(where, key, text, algorithm),
  })
}

/** Decrypts on request; gcTime 0 drops the plaintext once the page unmounts. */
export function useKmsDecrypt(where: RegionParams, key: string) {
  return useMutation({
    mutationFn: ({ ciphertext, algorithm }: { ciphertext: string; algorithm: string }) =>
      kms.decrypt(where, key, ciphertext, algorithm),
    gcTime: 0,
  })
}

export function useKmsSign(where: RegionParams, key: string) {
  return useMutation({
    mutationFn: ({ text, algorithm }: { text: string; algorithm: string }) =>
      kms.sign(where, key, text, algorithm),
  })
}

export function useKmsVerify(where: RegionParams, key: string) {
  return useMutation({
    mutationFn: (check: { text: string; signature: string; algorithm: string }) =>
      kms.verify(where, key, check),
  })
}

export function useKmsGenerateMac(where: RegionParams, key: string) {
  return useMutation({
    mutationFn: ({ text, algorithm }: { text: string; algorithm: string }) =>
      kms.generateMac(where, key, text, algorithm),
  })
}

export function useKmsVerifyMac(where: RegionParams, key: string) {
  return useMutation({
    mutationFn: (check: { text: string; mac: string; algorithm: string }) =>
      kms.verifyMac(where, key, check),
  })
}

/** Decrypts any symmetric ciphertext; KMS finds the key. Kept out of the cache. */
export function useKmsDecryptAny(where: RegionParams) {
  return useMutation({
    mutationFn: ({
      ciphertext,
      context,
    }: {
      ciphertext: string
      context?: Record<string, string>
    }) => kms.decryptAny(where, ciphertext, context),
    gcTime: 0,
  })
}

/** Encrypts base64 plaintext with a chosen key. */
export function useKmsEncryptBase64(where: RegionParams) {
  return useMutation({
    mutationFn: ({
      key,
      plaintext,
      context,
    }: {
      key: string
      plaintext: string
      context?: Record<string, string>
    }) => kms.encryptBase64(where, key, plaintext, context),
    gcTime: 0,
  })
}

/** A data key: kept out of the cache, as it holds a plaintext key. */
export function useKmsGenerateDataKey(where: RegionParams) {
  return useMutation({
    mutationFn: ({ key, context }: { key: string; context?: Record<string, string> }) =>
      kms.generateDataKey(where, key, context),
    gcTime: 0,
  })
}

export function useKmsGenerateRandom(where: RegionParams) {
  return useMutation({
    mutationFn: (bytes: number) => kms.generateRandom(where, bytes),
    gcTime: 0,
  })
}

export function useKmsPublicKey(where: RegionParams, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(where, key), "public-key"],
    queryFn: () => kms.publicKey(where, key),
  })
}

export function useKmsKeyRotation(where: RegionParams, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(where, key), "rotation"],
    queryFn: () => kms.rotation(where, key),
  })
}

export function useKmsKeyRotations(where: RegionParams, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(where, key), "rotations"],
    queryFn: () => kms.rotations(where, key),
  })
}

export function useKmsKeyLastUsage(where: RegionParams, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(where, key), "last-usage"],
    queryFn: () => kms.lastUsage(where, key),
  })
}

export function useKmsKeyPolicy(where: RegionParams, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(where, key), "policy"],
    queryFn: () => kms.policy(where, key),
  })
}

export function useKmsKeyTags(where: RegionParams, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(where, key), "tags"],
    queryFn: () => kms.tags(where, key),
  })
}

export function useSetKmsKeyRotation(where: RegionParams, key: string) {
  return useChange(
    (change: { enabled: boolean; days?: number }) =>
      change.enabled
        ? kms.enableRotation(where, key, change.days ?? 365)
        : kms.disableRotation(where, key),
    kmsKeys.all(where),
  )
}

export function useRotateKmsKeyNow(where: RegionParams, key: string) {
  return useChange(() => kms.rotateNow(where, key), kmsKeys.all(where))
}

export function useUpdateKmsKeyDescription(where: RegionParams, key: string) {
  return useChange(
    (description: string) => kms.updateDescription(where, key, description),
    kmsKeys.all(where),
  )
}

export function usePutKmsKeyPolicy(where: RegionParams, key: string) {
  return useChange((policy: string) => kms.putPolicy(where, key, policy), kmsKeys.all(where))
}

export function useSaveKmsKeyTags(where: RegionParams, key: string) {
  return useChange(
    ({ saved, next }: { saved: Pair[]; next: Pair[] }) => kms.saveTags(where, key, saved, next),
    kmsKeys.all(where),
  )
}
