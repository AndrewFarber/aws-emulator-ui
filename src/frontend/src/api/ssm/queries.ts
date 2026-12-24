// SSM: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import {
  type NewParameter,
  type NewVersion,
  type ParameterTag,
  type ParameterVersion,
  ssm,
} from "./client"

const ssmKeys = {
  all: (where: RegionParams) => ["ssm", where] as const,
  parameters: (where: RegionParams) => ["ssm", where, "parameters"] as const,
  list: (where: RegionParams, prefix: string) => ["ssm", where, "parameters", prefix] as const,
  values: (where: RegionParams, names: string[]) =>
    ["ssm", where, "parameters", "values", names] as const,
  parameter: (where: RegionParams, name: string) => ["ssm", where, "parameter", name] as const,
  history: (where: RegionParams, name: string) =>
    ["ssm", where, "parameter", name, "history"] as const,
  tags: (where: RegionParams, name: string) => ["ssm", where, "parameter", name, "tags"] as const,
  decrypted: (where: RegionParams, name: string) =>
    ["ssm", where, "parameter", name, "decrypted"] as const,
}

/** Parameters whose names begin with prefix; the last list stays shown while the next loads. */
export function useParameters(where: RegionParams, prefix: string) {
  return useQuery({
    queryKey: ssmKeys.list(where, prefix),
    queryFn: () => ssm.listParameters(where, prefix),
    placeholderData: (previous) => previous,
  })
}

/**
 * The current values of the named parameters, for the list, never decrypted
 * (SecureStrings are left out). Refetched with the lists.
 */
export function useParameterValues(where: RegionParams, names: string[]) {
  return useQuery({
    queryKey: ssmKeys.values(where, names),
    queryFn: () => ssm.getValues(where, names),
    enabled: names.length > 0,
    placeholderData: (previous) => previous,
  })
}

/** A parameter's current version, without decrypting a SecureString. */
export function useParameter(where: RegionParams, name: string) {
  return useQuery({
    queryKey: ssmKeys.parameter(where, name),
    queryFn: () => ssm.getParameter(where, name, false),
  })
}

/**
 * A SecureString's plain value, only while enabled (after Reveal, or while a
 * dialog that edits it is open). name may pick a version: "name:3". It is
 * dropped from the cache as soon as nothing shows it.
 */
export function useDecryptedValue(where: RegionParams, name: string, enabled: boolean) {
  return useQuery({
    queryKey: ssmKeys.decrypted(where, name),
    queryFn: async () => (await ssm.getParameter(where, name, true)).value,
    enabled,
    gcTime: 0,
  })
}

/** Every version of a parameter, newest first. */
export function useParameterHistory(where: RegionParams, name: string) {
  return useQuery({
    queryKey: ssmKeys.history(where, name),
    queryFn: () => ssm.getHistory(where, name),
  })
}

/** A parameter's tags. */
export function useParameterTags(where: RegionParams, name: string) {
  return useQuery({
    queryKey: ssmKeys.tags(where, name),
    queryFn: () => ssm.listTags(where, name),
  })
}

/**
 * What code reading a path gets, read when the person asks. A mutation, not a
 * query, so decrypted values are never cached: they live only in the dialog.
 */
export function useReadPath(where: RegionParams) {
  return useMutation({
    mutationFn: (read: { path: string; recursive: boolean; decrypt: boolean }) =>
      ssm.readPath(where, read.path, read.recursive, read.decrypt),
    gcTime: 0,
  })
}

/**
 * An SSM change; once it settles, the queries under invalidate refetch (all
 * of SSM unless a narrower key is given).
 */
function useSsmMutation<I, O>(
  where: RegionParams,
  mutationFn: (input: I) => Promise<O>,
  invalidate: readonly unknown[] = ssmKeys.all(where),
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: invalidate }),
  })
}

export function useCreateParameter(where: RegionParams) {
  return useSsmMutation(where, (parameter: NewParameter) => ssm.createParameter(where, parameter))
}

/** Writes a new version of a parameter; resolves to its version number. */
export function useOverwriteParameter(where: RegionParams) {
  return useSsmMutation(where, (change: NewVersion) => ssm.overwriteParameter(where, change))
}

/** Writes an older version's value as a new version; resolves to the new version's number. */
export function useRestoreVersion(where: RegionParams, name: string) {
  return useSsmMutation(where, (version: ParameterVersion) =>
    ssm.restoreVersion(where, name, version),
  )
}

/**
 * Writes pasted parameters one at a time (PutParameter, Overwrite only when
 * the person ticked it), going on past a failure. Resolves to each failure's
 * name and error; the list refreshes either way.
 */
export function usePasteParameters(where: RegionParams) {
  return useSsmMutation(
    where,
    async (paste: {
      parameters: Array<{ name: string; value: string }>
      type: NewParameter["type"]
      overwrite: boolean
    }) => {
      const failures: Array<{ name: string; error: unknown }> = []
      for (const p of paste.parameters) {
        const parameter = { name: p.name, type: paste.type, value: p.value }
        try {
          if (paste.overwrite) {
            await ssm.overwriteParameter(where, parameter)
          } else {
            await ssm.createParameter(where, parameter)
          }
        } catch (error) {
          failures.push({ name: p.name, error })
        }
      }
      return failures
    },
  )
}

/**
 * Deletes a parameter. Only the lists are refetched: the deleted parameter's
 * own views close, and refetching them would only fail.
 */
export function useDeleteParameter(where: RegionParams) {
  return useSsmMutation(
    where,
    (name: string) => ssm.deleteParameter(where, name),
    ssmKeys.parameters(where),
  )
}

/** Deletes many parameters, 10 a call; resolves to what was deleted and what wasn't. */
export function useDeleteParameters(where: RegionParams) {
  return useSsmMutation(
    where,
    (names: string[]) => ssm.deleteParameters(where, names),
    ssmKeys.parameters(where),
  )
}

/** Puts a label on a version; resolves to the labels SSM refused. */
export function useLabelVersion(where: RegionParams, name: string) {
  return useSsmMutation(
    where,
    (label: { version: number; labels: string[] }) =>
      ssm.labelVersion(where, name, label.version, label.labels),
    ssmKeys.history(where, name),
  )
}

/** Takes a label off a version. */
export function useUnlabelVersion(where: RegionParams, name: string) {
  return useSsmMutation(
    where,
    (label: { version: number; label: string }) =>
      ssm.unlabelVersion(where, name, label.version, [label.label]),
    ssmKeys.history(where, name),
  )
}

/** Saves a parameter's edited tags against the ones read. */
export function useSaveParameterTags(where: RegionParams, name: string) {
  return useSsmMutation(
    where,
    (tags: { saved: ParameterTag[]; edited: ParameterTag[] }) =>
      ssm.saveTags(where, name, tags.saved, tags.edited),
    ssmKeys.tags(where, name),
  )
}
