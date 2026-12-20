// KMS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Pair } from "@/components/pairs"
import { kms } from "./client"

const kmsKeys = {
  all: (instance: string) => ["kms", instance] as const,
  keys: (instance: string) => ["kms", instance, "keys"] as const,
  key: (instance: string, key: string) => ["kms", instance, "key", key] as const,
  aliases: (instance: string, key: string) => ["kms", instance, "aliases", key] as const,
}

/** Every key with its details and aliases. */
export function useKmsKeys(instance: string) {
  return useQuery({
    queryKey: kmsKeys.keys(instance),
    queryFn: () => kms.listKeys(instance),
  })
}

export function useKmsKey(instance: string, key: string) {
  return useQuery({
    queryKey: kmsKeys.key(instance, key),
    queryFn: () => kms.describeKey(instance, key),
  })
}

export function useKmsKeyAliases(instance: string, key: string) {
  return useQuery({
    queryKey: kmsKeys.aliases(instance, key),
    queryFn: () => kms.listAliases(instance, key),
  })
}

/** Any change to a key or alias refreshes everything the KMS console read from the instance. */
function useKmsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: kmsKeys.all(instance) }),
  })
}

/**
 * Creates a key and, when given one, its alias. Returns the key's ID, and
 * the alias's error when only the alias failed, since the key exists anyway.
 */
export function useCreateKmsKey(instance: string) {
  return useKmsMutation(
    instance,
    async (key: {
      description?: string
      spec: string
      usage: string
      tags: Pair[]
      alias?: string
    }) => {
      const id = await kms.createKey(instance, key)
      if (!key.alias) return { id }
      try {
        await kms.createAlias(instance, id, key.alias)
      } catch (aliasError) {
        return { id, aliasError }
      }
      return { id }
    },
  )
}

export function useCreateKmsAlias(instance: string, key: string) {
  return useKmsMutation(instance, (alias: string) => kms.createAlias(instance, key, alias))
}

export function useDeleteKmsAlias(instance: string) {
  return useKmsMutation(instance, (alias: string) => kms.deleteAlias(instance, alias))
}

export function useEnableKmsKey(instance: string) {
  return useKmsMutation(instance, (key: string) => kms.enableKey(instance, key))
}

export function useDisableKmsKey(instance: string) {
  return useKmsMutation(instance, (key: string) => kms.disableKey(instance, key))
}

export function useScheduleKmsKeyDeletion(instance: string) {
  return useKmsMutation(instance, ({ key, days }: { key: string; days: number }) =>
    kms.scheduleDeletion(instance, key, days),
  )
}

export function useCancelKmsKeyDeletion(instance: string) {
  return useKmsMutation(instance, (key: string) => kms.cancelDeletion(instance, key))
}

// Trying a key changes nothing in it, so these mutations refresh nothing.

export function useKmsEncrypt(instance: string, key: string) {
  return useMutation({
    mutationFn: ({ text, algorithm }: { text: string; algorithm: string }) =>
      kms.encrypt(instance, key, text, algorithm),
  })
}

/** Decrypts on request; gcTime 0 drops the plaintext once the page unmounts. */
export function useKmsDecrypt(instance: string, key: string) {
  return useMutation({
    mutationFn: ({ ciphertext, algorithm }: { ciphertext: string; algorithm: string }) =>
      kms.decrypt(instance, key, ciphertext, algorithm),
    gcTime: 0,
  })
}

export function useKmsSign(instance: string, key: string) {
  return useMutation({
    mutationFn: ({ text, algorithm }: { text: string; algorithm: string }) =>
      kms.sign(instance, key, text, algorithm),
  })
}

export function useKmsVerify(instance: string, key: string) {
  return useMutation({
    mutationFn: (check: { text: string; signature: string; algorithm: string }) =>
      kms.verify(instance, key, check),
  })
}

export function useKmsGenerateMac(instance: string, key: string) {
  return useMutation({
    mutationFn: ({ text, algorithm }: { text: string; algorithm: string }) =>
      kms.generateMac(instance, key, text, algorithm),
  })
}

export function useKmsVerifyMac(instance: string, key: string) {
  return useMutation({
    mutationFn: (check: { text: string; mac: string; algorithm: string }) =>
      kms.verifyMac(instance, key, check),
  })
}

/** Decrypts any symmetric ciphertext; KMS finds the key. Kept out of the cache. */
export function useKmsDecryptAny(instance: string) {
  return useMutation({
    mutationFn: ({
      ciphertext,
      context,
    }: {
      ciphertext: string
      context?: Record<string, string>
    }) => kms.decryptAny(instance, ciphertext, context),
    gcTime: 0,
  })
}

/** Encrypts base64 plaintext with a chosen key. */
export function useKmsEncryptBase64(instance: string) {
  return useMutation({
    mutationFn: ({
      key,
      plaintext,
      context,
    }: {
      key: string
      plaintext: string
      context?: Record<string, string>
    }) => kms.encryptBase64(instance, key, plaintext, context),
    gcTime: 0,
  })
}

/** A data key: kept out of the cache, as it holds a plaintext key. */
export function useKmsGenerateDataKey(instance: string) {
  return useMutation({
    mutationFn: ({ key, context }: { key: string; context?: Record<string, string> }) =>
      kms.generateDataKey(instance, key, context),
    gcTime: 0,
  })
}

export function useKmsGenerateRandom(instance: string) {
  return useMutation({
    mutationFn: (bytes: number) => kms.generateRandom(instance, bytes),
    gcTime: 0,
  })
}

export function useKmsPublicKey(instance: string, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(instance, key), "public-key"],
    queryFn: () => kms.publicKey(instance, key),
  })
}

export function useKmsKeyRotation(instance: string, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(instance, key), "rotation"],
    queryFn: () => kms.rotation(instance, key),
  })
}

export function useKmsKeyRotations(instance: string, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(instance, key), "rotations"],
    queryFn: () => kms.rotations(instance, key),
  })
}

export function useKmsKeyLastUsage(instance: string, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(instance, key), "last-usage"],
    queryFn: () => kms.lastUsage(instance, key),
  })
}

export function useKmsKeyPolicy(instance: string, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(instance, key), "policy"],
    queryFn: () => kms.policy(instance, key),
  })
}

export function useKmsKeyTags(instance: string, key: string) {
  return useQuery({
    queryKey: [...kmsKeys.key(instance, key), "tags"],
    queryFn: () => kms.tags(instance, key),
  })
}

export function useSetKmsKeyRotation(instance: string, key: string) {
  return useKmsMutation(instance, (change: { enabled: boolean; days?: number }) =>
    change.enabled
      ? kms.enableRotation(instance, key, change.days ?? 365)
      : kms.disableRotation(instance, key),
  )
}

export function useRotateKmsKeyNow(instance: string, key: string) {
  return useKmsMutation(instance, () => kms.rotateNow(instance, key))
}

export function useUpdateKmsKeyDescription(instance: string, key: string) {
  return useKmsMutation(instance, (description: string) =>
    kms.updateDescription(instance, key, description),
  )
}

export function usePutKmsKeyPolicy(instance: string, key: string) {
  return useKmsMutation(instance, (policy: string) => kms.putPolicy(instance, key, policy))
}

export function useSaveKmsKeyTags(instance: string, key: string) {
  return useKmsMutation(instance, ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
    kms.saveTags(instance, key, saved, next),
  )
}
