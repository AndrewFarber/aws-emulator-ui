// Secrets Manager: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { tagChanges } from "./changes"
import {
  type NewSecret,
  type PasswordOptions,
  type RotationSetup,
  type SecretDeletion,
  type SecretTag,
  type StageMove,
  secretsManager,
} from "./client"

const secretsManagerKeys = {
  all: (instance: string) => ["secretsmanager", instance] as const,
  secrets: (instance: string) => ["secretsmanager", instance, "secrets"] as const,
  secret: (instance: string, name: string) => ["secretsmanager", instance, "secret", name] as const,
  versions: (instance: string, name: string) =>
    ["secretsmanager", instance, "versions", name] as const,
  policy: (instance: string, name: string) => ["secretsmanager", instance, "policy", name] as const,
}

/** How often a page polls while rotation is making a version, in milliseconds. */
const rotationPollMs = 2000

export function useSecrets(instance: string) {
  return useQuery({
    queryKey: secretsManagerKeys.secrets(instance),
    queryFn: () => secretsManager.listSecrets(instance),
  })
}

/** A secret's details, never its value; polled while poll is set (a rotation is running). */
export function useSecret(instance: string, name: string, poll = false) {
  return useQuery({
    queryKey: secretsManagerKeys.secret(instance, name),
    queryFn: () => secretsManager.describeSecret(instance, name),
    refetchInterval: poll ? rotationPollMs : false,
  })
}

/** A secret's versions; polled while poll is set (a rotation is running). */
export function useSecretVersions(instance: string, name: string, poll = false) {
  return useQuery({
    queryKey: secretsManagerKeys.versions(instance, name),
    queryFn: () => secretsManager.listVersions(instance, name),
    refetchInterval: poll ? rotationPollMs : false,
  })
}

/** The secret's resource policy (its JSON text), or undefined when it has none. */
export function useResourcePolicy(instance: string, name: string) {
  return useQuery({
    queryKey: secretsManagerKeys.policy(instance, name),
    queryFn: () => secretsManager.getResourcePolicy(instance, name),
  })
}

/**
 * Reads a version's value (the current one without a version ID) when a
 * person asks. A mutation, not a query, so nothing fetches it on its own;
 * gcTime 0 drops it once the page unmounts.
 */
export function useRevealSecretValue(instance: string, name: string, versionId?: string) {
  return useMutation({
    mutationFn: () => secretsManager.getValue(instance, name, versionId),
    gcTime: 0,
  })
}

/** Makes a random password when a person asks; nothing is stored, so nothing refreshes. */
export function useRandomPassword(instance: string) {
  return useMutation({
    mutationFn: (options: PasswordOptions) => secretsManager.randomPassword(instance, options),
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
  return useSecretsManagerMutation(instance, (secret: NewSecret) =>
    secretsManager.createSecret(instance, secret),
  )
}

export function usePutSecretValue(instance: string, name: string) {
  return useSecretsManagerMutation(instance, (value: string) =>
    secretsManager.putValue(instance, name, value),
  )
}

export function useUpdateSecretDetails(instance: string, name: string) {
  return useSecretsManagerMutation(
    instance,
    (details: { description: string; kmsKeyId?: string }) =>
      secretsManager.updateDetails(instance, name, details),
  )
}

/** Turns the saved tags into the edited ones: removes, then adds and changes. */
export function useSaveSecretTags(instance: string, name: string) {
  return useSecretsManagerMutation(
    instance,
    async ({ saved, edited }: { saved: SecretTag[]; edited: SecretTag[] }) => {
      const { put, remove } = tagChanges(saved, edited)
      if (remove.length > 0) await secretsManager.untagSecret(instance, name, remove)
      if (put.length > 0) await secretsManager.tagSecret(instance, name, put)
    },
  )
}

export function useMoveStage(instance: string, name: string) {
  return useSecretsManagerMutation(instance, (move: StageMove) =>
    secretsManager.moveStage(instance, name, move),
  )
}

/** Sets up rotation with a setup; rotates now, as configured, without one. */
export function useRotateSecret(instance: string, name: string) {
  return useSecretsManagerMutation(instance, (setup: RotationSetup | undefined) =>
    secretsManager.rotateSecret(instance, name, setup),
  )
}

export function useCancelRotation(instance: string, name: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => secretsManager.cancelRotation(instance, name),
    onSettled: () => qc.invalidateQueries({ queryKey: secretsManagerKeys.all(instance) }),
  })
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
