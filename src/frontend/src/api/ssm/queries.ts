// SSM: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  type NewParameter,
  type NewVersion,
  type ParameterTag,
  type ParameterVersion,
  ssm,
} from "./client"

const ssmKeys = {
  all: (instance: string) => ["ssm", instance] as const,
  parameters: (instance: string) => ["ssm", instance, "parameters"] as const,
  list: (instance: string, prefix: string) => ["ssm", instance, "parameters", prefix] as const,
  values: (instance: string, names: string[]) =>
    ["ssm", instance, "parameters", "values", names] as const,
  parameter: (instance: string, name: string) => ["ssm", instance, "parameter", name] as const,
  history: (instance: string, name: string) =>
    ["ssm", instance, "parameter", name, "history"] as const,
  tags: (instance: string, name: string) => ["ssm", instance, "parameter", name, "tags"] as const,
  decrypted: (instance: string, name: string) =>
    ["ssm", instance, "parameter", name, "decrypted"] as const,
}

/** Parameters whose names begin with prefix; the last list stays shown while the next loads. */
export function useParameters(instance: string, prefix: string) {
  return useQuery({
    queryKey: ssmKeys.list(instance, prefix),
    queryFn: () => ssm.listParameters(instance, prefix),
    placeholderData: (previous) => previous,
  })
}

/**
 * The current values of the named parameters, for the list, never decrypted
 * (SecureStrings are left out). Refetched with the lists.
 */
export function useParameterValues(instance: string, names: string[]) {
  return useQuery({
    queryKey: ssmKeys.values(instance, names),
    queryFn: () => ssm.getValues(instance, names),
    enabled: names.length > 0,
    placeholderData: (previous) => previous,
  })
}

/** A parameter's current version, without decrypting a SecureString. */
export function useParameter(instance: string, name: string) {
  return useQuery({
    queryKey: ssmKeys.parameter(instance, name),
    queryFn: () => ssm.getParameter(instance, name, false),
  })
}

/**
 * A SecureString's plain value, only while enabled (after Reveal, or while a
 * dialog that edits it is open). name may pick a version: "name:3". It is
 * dropped from the cache as soon as nothing shows it.
 */
export function useDecryptedValue(instance: string, name: string, enabled: boolean) {
  return useQuery({
    queryKey: ssmKeys.decrypted(instance, name),
    queryFn: async () => (await ssm.getParameter(instance, name, true)).value,
    enabled,
    gcTime: 0,
  })
}

/** Every version of a parameter, newest first. */
export function useParameterHistory(instance: string, name: string) {
  return useQuery({
    queryKey: ssmKeys.history(instance, name),
    queryFn: () => ssm.getHistory(instance, name),
  })
}

/** A parameter's tags. */
export function useParameterTags(instance: string, name: string) {
  return useQuery({
    queryKey: ssmKeys.tags(instance, name),
    queryFn: () => ssm.listTags(instance, name),
  })
}

/**
 * What code reading a path gets, read when the person asks. A mutation, not a
 * query, so decrypted values are never cached: they live only in the dialog.
 */
export function useReadPath(instance: string) {
  return useMutation({
    mutationFn: (read: { path: string; recursive: boolean; decrypt: boolean }) =>
      ssm.readPath(instance, read.path, read.recursive, read.decrypt),
    gcTime: 0,
  })
}

/**
 * An SSM change; once it settles, the queries under invalidate refetch (all
 * of SSM unless a narrower key is given).
 */
function useSsmMutation<I, O>(
  instance: string,
  mutationFn: (input: I) => Promise<O>,
  invalidate: readonly unknown[] = ssmKeys.all(instance),
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: invalidate }),
  })
}

export function useCreateParameter(instance: string) {
  return useSsmMutation(instance, (parameter: NewParameter) =>
    ssm.createParameter(instance, parameter),
  )
}

/** Writes a new version of a parameter; resolves to its version number. */
export function useOverwriteParameter(instance: string) {
  return useSsmMutation(instance, (change: NewVersion) => ssm.overwriteParameter(instance, change))
}

/** Writes an older version's value as a new version; resolves to the new version's number. */
export function useRestoreVersion(instance: string, name: string) {
  return useSsmMutation(instance, (version: ParameterVersion) =>
    ssm.restoreVersion(instance, name, version),
  )
}

/**
 * Writes pasted parameters one at a time (PutParameter, Overwrite only when
 * the person ticked it), going on past a failure. Resolves to each failure's
 * name and error; the list refreshes either way.
 */
export function usePasteParameters(instance: string) {
  return useSsmMutation(
    instance,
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
            await ssm.overwriteParameter(instance, parameter)
          } else {
            await ssm.createParameter(instance, parameter)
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
export function useDeleteParameter(instance: string) {
  return useSsmMutation(
    instance,
    (name: string) => ssm.deleteParameter(instance, name),
    ssmKeys.parameters(instance),
  )
}

/** Deletes many parameters, 10 a call; resolves to what was deleted and what wasn't. */
export function useDeleteParameters(instance: string) {
  return useSsmMutation(
    instance,
    (names: string[]) => ssm.deleteParameters(instance, names),
    ssmKeys.parameters(instance),
  )
}

/** Puts a label on a version; resolves to the labels SSM refused. */
export function useLabelVersion(instance: string, name: string) {
  return useSsmMutation(
    instance,
    (label: { version: number; labels: string[] }) =>
      ssm.labelVersion(instance, name, label.version, label.labels),
    ssmKeys.history(instance, name),
  )
}

/** Takes a label off a version. */
export function useUnlabelVersion(instance: string, name: string) {
  return useSsmMutation(
    instance,
    (label: { version: number; label: string }) =>
      ssm.unlabelVersion(instance, name, label.version, [label.label]),
    ssmKeys.history(instance, name),
  )
}

/** Saves a parameter's edited tags against the ones read. */
export function useSaveParameterTags(instance: string, name: string) {
  return useSsmMutation(
    instance,
    (tags: { saved: ParameterTag[]; edited: ParameterTag[] }) =>
      ssm.saveTags(instance, name, tags.saved, tags.edited),
    ssmKeys.tags(instance, name),
  )
}
