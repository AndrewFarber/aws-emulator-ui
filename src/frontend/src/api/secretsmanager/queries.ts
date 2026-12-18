// Secrets Manager: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type SecretDeletion, secretsManager } from "./client"

const secretsManagerKeys = {
  all: (instance: string) => ["secretsmanager", instance] as const,
  secrets: (instance: string) => ["secretsmanager", instance, "secrets"] as const,
  secret: (instance: string, name: string) => ["secretsmanager", instance, "secret", name] as const,
  versions: (instance: string, name: string) =>
    ["secretsmanager", instance, "versions", name] as const,
}

export function useSecrets(instance: string) {
  return useQuery({
    queryKey: secretsManagerKeys.secrets(instance),
    queryFn: () => secretsManager.listSecrets(instance),
  })
}

/** A secret's details, never its value. */
export function useSecret(instance: string, name: string) {
  return useQuery({
    queryKey: secretsManagerKeys.secret(instance, name),
    queryFn: () => secretsManager.describeSecret(instance, name),
  })
}

export function useSecretVersions(instance: string, name: string) {
  return useQuery({
    queryKey: secretsManagerKeys.versions(instance, name),
    queryFn: () => secretsManager.listVersions(instance, name),
  })
}

/**
 * Reads a secret's value when a person asks. A mutation, not a query, so
 * nothing fetches it on its own; gcTime 0 drops it once the page unmounts.
 */
export function useRevealSecretValue(instance: string, name: string) {
  return useMutation({
    mutationFn: () => secretsManager.getValue(instance, name),
    gcTime: 0,
  })
}

/** Any change to a secret refreshes every Secrets Manager view of the instance. */
function useSecretsManagerMutation<T, R>(
  instance: string,
  mutationFn: (variables: T) => Promise<R>,
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: secretsManagerKeys.all(instance) }),
  })
}

export function useCreateSecret(instance: string) {
  return useSecretsManagerMutation(
    instance,
    (secret: { name: string; description?: string; value: string; kmsKeyId?: string }) =>
      secretsManager.createSecret(instance, secret),
  )
}

export function usePutSecretValue(instance: string, name: string) {
  return useSecretsManagerMutation(instance, (value: string) =>
    secretsManager.putValue(instance, name, value),
  )
}

export function useDeleteSecret(instance: string) {
  return useSecretsManagerMutation(
    instance,
    ({ name, deletion }: { name: string; deletion: SecretDeletion }) =>
      secretsManager.deleteSecret(instance, name, deletion),
  )
}

export function useRestoreSecret(instance: string) {
  return useSecretsManagerMutation(instance, (name: string) =>
    secretsManager.restoreSecret(instance, name),
  )
}
