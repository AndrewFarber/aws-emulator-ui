// Secrets Manager: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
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
  all: (where: RegionParams) => ["secretsmanager", where] as const,
  secrets: (where: RegionParams) => ["secretsmanager", where, "secrets"] as const,
  secret: (where: RegionParams, name: string) => ["secretsmanager", where, "secret", name] as const,
  versions: (where: RegionParams, name: string) =>
    ["secretsmanager", where, "versions", name] as const,
  policy: (where: RegionParams, name: string) => ["secretsmanager", where, "policy", name] as const,
}

/** How often a page polls while rotation is making a version, in milliseconds. */
const rotationPollMs = 2000

export function useSecrets(where: RegionParams) {
  return useQuery({
    queryKey: secretsManagerKeys.secrets(where),
    queryFn: () => secretsManager.listSecrets(where),
  })
}

/** A secret's details, never its value; polled while poll is set (a rotation is running). */
export function useSecret(where: RegionParams, name: string, poll = false) {
  return useQuery({
    queryKey: secretsManagerKeys.secret(where, name),
    queryFn: () => secretsManager.describeSecret(where, name),
    refetchInterval: poll ? rotationPollMs : false,
  })
}

/** A secret's versions; polled while poll is set (a rotation is running). */
export function useSecretVersions(where: RegionParams, name: string, poll = false) {
  return useQuery({
    queryKey: secretsManagerKeys.versions(where, name),
    queryFn: () => secretsManager.listVersions(where, name),
    refetchInterval: poll ? rotationPollMs : false,
  })
}

/** The secret's resource policy (its JSON text), or undefined when it has none. */
export function useResourcePolicy(where: RegionParams, name: string) {
  return useQuery({
    queryKey: secretsManagerKeys.policy(where, name),
    queryFn: () => secretsManager.getResourcePolicy(where, name),
  })
}

/**
 * Reads a version's value (the current one without a version ID) when a
 * person asks. A mutation, not a query, so nothing fetches it on its own;
 * gcTime 0 drops it once the page unmounts.
 */
export function useRevealSecretValue(where: RegionParams, name: string, versionId?: string) {
  return useMutation({
    mutationFn: () => secretsManager.getValue(where, name, versionId),
    gcTime: 0,
  })
}

/** Makes a random password when a person asks; nothing is stored, so nothing refreshes. */
export function useRandomPassword(where: RegionParams) {
  return useMutation({
    mutationFn: (options: PasswordOptions) => secretsManager.randomPassword(where, options),
    gcTime: 0,
  })
}

export function useCreateSecret(where: RegionParams) {
  return useChange(
    (secret: NewSecret) => secretsManager.createSecret(where, secret),
    secretsManagerKeys.all(where),
  )
}

export function usePutSecretValue(where: RegionParams, name: string) {
  return useChange(
    (value: string) => secretsManager.putValue(where, name, value),
    secretsManagerKeys.all(where),
  )
}

export function useUpdateSecretDetails(where: RegionParams, name: string) {
  return useChange(
    (details: { description: string; kmsKeyId?: string }) =>
      secretsManager.updateDetails(where, name, details),
    secretsManagerKeys.all(where),
  )
}

/** Turns the saved tags into the edited ones: removes, then adds and changes. */
export function useSaveSecretTags(where: RegionParams, name: string) {
  return useChange(async ({ saved, edited }: { saved: SecretTag[]; edited: SecretTag[] }) => {
    const { put, remove } = tagChanges(saved, edited)
    if (remove.length > 0) await secretsManager.untagSecret(where, name, remove)
    if (put.length > 0) await secretsManager.tagSecret(where, name, put)
  }, secretsManagerKeys.all(where))
}

export function useMoveStage(where: RegionParams, name: string) {
  return useChange(
    (move: StageMove) => secretsManager.moveStage(where, name, move),
    secretsManagerKeys.all(where),
  )
}

/** Sets up rotation with a setup; rotates now, as configured, without one. */
export function useRotateSecret(where: RegionParams, name: string) {
  return useChange(
    (setup: RotationSetup | undefined) => secretsManager.rotateSecret(where, name, setup),
    secretsManagerKeys.all(where),
  )
}

export function useCancelRotation(where: RegionParams, name: string) {
  return useChange(() => secretsManager.cancelRotation(where, name), secretsManagerKeys.all(where))
}

export function useDeleteSecret(where: RegionParams) {
  return useChange(
    ({ name, deletion }: { name: string; deletion: SecretDeletion }) =>
      secretsManager.deleteSecret(where, name, deletion),
    secretsManagerKeys.all(where),
  )
}

export function useRestoreSecret(where: RegionParams) {
  return useChange(
    (name: string) => secretsManager.restoreSecret(where, name),
    secretsManagerKeys.all(where),
  )
}
