// KMS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type KeySpec, type KeyUsage, kms } from "./client"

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

/** Any change to a key or alias refreshes every KMS view of the instance. */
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
    async (key: { description?: string; spec: KeySpec; usage: KeyUsage; alias?: string }) => {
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
