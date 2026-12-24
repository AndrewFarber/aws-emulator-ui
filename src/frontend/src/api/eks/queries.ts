// EKS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { eks } from "./client"
import { changing } from "./map"

const eksKeys = {
  all: (where: RegionParams) => ["eks", where] as const,
  clusters: (where: RegionParams) => ["eks", where, "clusters"] as const,
  cluster: (where: RegionParams, name: string) => ["eks", where, "cluster", name] as const,
}

/** How often something on its way (creating, updating) is read again. */
const changingPollMs = 2_000

export function useClusters(where: RegionParams) {
  return useQuery({
    queryKey: eksKeys.clusters(where),
    queryFn: () => eks.clusters(where),
    refetchInterval: (q) =>
      q.state.data?.some((c) => changing(c.status)) ? changingPollMs : false,
  })
}

export function useCluster(where: RegionParams, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(where, name), "summary"] as const,
    queryFn: () => eks.cluster(where, name),
    refetchInterval: (q) =>
      q.state.data && changing(q.state.data.status) ? changingPollMs : false,
  })
}

export function useNodegroups(where: RegionParams, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(where, name), "nodegroups"] as const,
    queryFn: () => eks.nodegroups(where, name),
    refetchInterval: (q) =>
      q.state.data?.some((n) => changing(n.status)) ? changingPollMs : false,
  })
}

export function useFargateProfiles(where: RegionParams, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(where, name), "fargate"] as const,
    queryFn: () => eks.fargateProfiles(where, name),
  })
}

/** The cluster's and its node groups' updates, read again while one is in progress. */
export function useUpdates(where: RegionParams, name: string, nodegroups: string[] | undefined) {
  return useQuery({
    queryKey: [...eksKeys.cluster(where, name), "updates", nodegroups] as const,
    queryFn: () => eks.updates(where, name, nodegroups ?? []),
    enabled: nodegroups !== undefined,
    refetchInterval: (q) =>
      q.state.data?.some((u) => u.status === "InProgress") ? changingPollMs : false,
  })
}

export function useInsights(where: RegionParams, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(where, name), "insights"] as const,
    queryFn: () => eks.insights(where, name),
  })
}

export function useAddons(where: RegionParams, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(where, name), "addons"] as const,
    queryFn: () => eks.addons(where, name),
  })
}

export function useAddonVersions(where: RegionParams, addon: string, kubernetesVersion: string) {
  return useQuery({
    queryKey: [...eksKeys.all(where), "addon-versions", addon, kubernetesVersion] as const,
    queryFn: () => eks.addonVersions(where, addon, kubernetesVersion),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useAccessEntries(where: RegionParams, name: string) {
  return useQuery({
    queryKey: [...eksKeys.cluster(where, name), "access"] as const,
    queryFn: () => eks.accessEntries(where, name),
  })
}

/** What a change to a cluster makes stale: everything about it, and the list. */
function useClusterChanged(where: RegionParams, name: string) {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: eksKeys.cluster(where, name) }),
      qc.invalidateQueries({ queryKey: eksKeys.clusters(where) }),
    ])
}

export function useUpgrade(where: RegionParams, name: string) {
  const changed = useClusterChanged(where, name)
  return useMutation({
    mutationFn: (version: string) => eks.upgrade(where, name, version),
    onSettled: changed,
  })
}

export function useScale(where: RegionParams, name: string) {
  const changed = useClusterChanged(where, name)
  return useMutation({
    mutationFn: ({
      nodegroup,
      sizes,
    }: {
      nodegroup: string
      sizes: { min: number; desired: number; max: number }
    }) => eks.scale(where, name, nodegroup, sizes),
    onSettled: changed,
  })
}

export function useDeleteCluster(where: RegionParams) {
  return useChange((name: string) => eks.deleteCluster(where, name), eksKeys.all(where))
}
