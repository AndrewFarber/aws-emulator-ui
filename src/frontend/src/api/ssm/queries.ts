// SSM: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type ParameterType, ssm } from "./client"

const ssmKeys = {
  all: (instance: string) => ["ssm", instance] as const,
  parameters: (instance: string) => ["ssm", instance, "parameters"] as const,
  list: (instance: string, prefix: string) => ["ssm", instance, "parameters", prefix] as const,
  parameter: (instance: string, name: string) => ["ssm", instance, "parameter", name] as const,
  history: (instance: string, name: string) =>
    ["ssm", instance, "parameter", name, "history"] as const,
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

/** A parameter's current version, without decrypting a SecureString. */
export function useParameter(instance: string, name: string) {
  return useQuery({
    queryKey: ssmKeys.parameter(instance, name),
    queryFn: () => ssm.getParameter(instance, name, false),
  })
}

/**
 * A SecureString's plain value, only while enabled (after Reveal). It is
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

export function useCreateParameter(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (parameter: {
      name: string
      type: ParameterType
      value: string
      description?: string
    }) => ssm.createParameter(instance, parameter),
    onSettled: () => qc.invalidateQueries({ queryKey: ssmKeys.all(instance) }),
  })
}

export function usePutParameterValue(instance: string, name: string, type: ParameterType) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (value: string) => ssm.putValue(instance, name, type, value),
    onSettled: () => qc.invalidateQueries({ queryKey: ssmKeys.all(instance) }),
  })
}

/**
 * Deletes a parameter. Only the lists are refetched: the deleted parameter's
 * own views close, and refetching them would only fail.
 */
export function useDeleteParameter(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => ssm.deleteParameter(instance, name),
    onSettled: () => qc.invalidateQueries({ queryKey: ssmKeys.parameters(instance) }),
  })
}
