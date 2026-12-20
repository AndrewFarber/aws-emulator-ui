// EKS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { eks } from "./client"
import { changing } from "./map"

const eksKeys = {
  all: (instance: string) => ["eks", instance] as const,
  clusters: (instance: string) => ["eks", instance, "clusters"] as const,
  cluster: (instance: string, name: string) => ["eks", instance, "cluster", name] as const,
}

/** How often something on its way (creating, updating) is read again. */
const changingPollMs = 2_000

export function useClusters(instance: string) {
  return useQuery({
    queryKey: eksKeys.clusters(instance),
    queryFn: () => eks.clusters(instance),
    refetchInterval: (q) =>
      q.state.data?.some((c) => changing(c.status)) ? changingPollMs : false,
  })
}

export function useCluster(instance: string, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(instance, name), "summary"] as const,
    queryFn: () => eks.cluster(instance, name),
    refetchInterval: (q) =>
      q.state.data && changing(q.state.data.status) ? changingPollMs : false,
  })
}

export function useNodegroups(instance: string, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(instance, name), "nodegroups"] as const,
    queryFn: () => eks.nodegroups(instance, name),
    refetchInterval: (q) =>
      q.state.data?.some((n) => changing(n.status)) ? changingPollMs : false,
  })
}

export function useFargateProfiles(instance: string, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(instance, name), "fargate"] as const,
    queryFn: () => eks.fargateProfiles(instance, name),
  })
}

/** The cluster's and its node groups' updates, read again while one is in progress. */
export function useUpdates(instance: string, name: string, nodegroups: string[] | undefined) {
  return useQuery({
    queryKey: [...eksKeys.cluster(instance, name), "updates", nodegroups] as const,
    queryFn: () => eks.updates(instance, name, nodegroups ?? []),
    enabled: nodegroups !== undefined,
    refetchInterval: (q) =>
      q.state.data?.some((u) => u.status === "InProgress") ? changingPollMs : false,
  })
}

export function useInsights(instance: string, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(instance, name), "insights"] as const,
    queryFn: () => eks.insights(instance, name),
  })
}

export function useAddons(instance: string, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(instance, name), "addons"] as const,
    queryFn: () => eks.addons(instance, name),
  })
}

export function useAddonVersions(instance: string, addon: string, kubernetesVersion: string) {
  return useQuery({
    queryKey: [...eksKeys.all(instance), "addon-versions", addon, kubernetesVersion] as const,
    queryFn: () => eks.addonVersions(instance, addon, kubernetesVersion),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useAccessEntries(instance: string, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(instance, name), "access"] as const,
    queryFn: () => eks.accessEntries(instance, name),
  })
}

/** What a change to a cluster makes stale: everything about it, and the list. */
function useClusterChanged(instance: string, name: string) {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: eksKeys.cluster(instance, name) }),
      qc.invalidateQueries({ queryKey: eksKeys.clusters(instance) }),
    ])
}

export function useUpgrade(instance: string, name: string) {
  const changed = useClusterChanged(instance, name)
  return useMutation({
    mutationFn: (version: string) => eks.upgrade(instance, name, version),
    onSettled: changed,
  })
}

export function useScale(instance: string, name: string) {
  const changed = useClusterChanged(instance, name)
  return useMutation({
    mutationFn: ({
      nodegroup,
      sizes,
    }: {
      nodegroup: string
      sizes: { min: number; desired: number; max: number }
    }) => eks.scale(instance, name, nodegroup, sizes),
    onSettled: changed,
  })
}

export function useDeleteCluster(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => eks.deleteCluster(instance, name),
    onSettled: () => qc.invalidateQueries({ queryKey: eksKeys.all(instance) }),
  })
}
