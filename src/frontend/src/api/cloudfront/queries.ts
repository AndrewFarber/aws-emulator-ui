// CloudFront: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { s3Keys } from "../s3/queries"
import {
  cloudFront,
  type DistributionDeleteStep,
  type DistributionFunctionAssociation,
  type NewDistribution,
} from "./client"

const distributionKeys = {
  all: (where: RegionParams) => ["cloudfront", where, "distributions"] as const,
  list: (where: RegionParams) => ["cloudfront", where, "distributions", "list"] as const,
  one: (where: RegionParams, id: string) => ["cloudfront", where, "distributions", id] as const,
  invalidations: (where: RegionParams, id: string) =>
    ["cloudfront", where, "distributions", id, "invalidations"] as const,
  liveFunctions: (where: RegionParams) =>
    ["cloudfront", where, "distributions", "live-functions"] as const,
  cachePolicies: (where: RegionParams) =>
    ["cloudfront", where, "distributions", "cache-policies"] as const,
}

/** How often a view refetches while a change propagates; on an instance it takes moments. */
const distributionSettlingPollMs = 1_000

/** Every distribution, refetched while any change of one is still propagating. */
export function useDistributions(where: RegionParams) {
  return useQuery({
    queryKey: distributionKeys.list(where),
    queryFn: () => cloudFront.listDistributions(where),
    refetchInterval: (q) =>
      q.state.data?.some((d) => d.status !== "Deployed") ? distributionSettlingPollMs : false,
  })
}

/** One distribution, refetched while its last change is still propagating. */
export function useDistribution(where: RegionParams, id: string) {
  return useQuery({
    queryKey: distributionKeys.one(where, id),
    queryFn: () => cloudFront.getDistribution(where, id),
    refetchInterval: (q) =>
      q.state.data && q.state.data.status !== "Deployed" ? distributionSettlingPollMs : false,
  })
}

/** Creates a distribution; resolves to its ID, and the bucket policy's error if it failed. */
export function useCreateDistribution(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (distribution: NewDistribution) =>
      cloudFront.createDistribution(where, distribution),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: distributionKeys.all(where) })
      // The bucket policy may have changed.
      void qc.invalidateQueries({ queryKey: s3Keys.all(where) })
    },
  })
}

/**
 * Disables a distribution if needed, waits until it is deployed, then deletes
 * it. Only the list is refetched: the deleted distribution's own views would only fail.
 */
export function useDeleteDistribution(where: RegionParams) {
  return useChange(
    (args: { id: string; onStep: (step: DistributionDeleteStep) => void }) =>
      cloudFront.deleteDistribution(where, args.id, args.onStep),
    distributionKeys.list(where),
  )
}

/** Enables or disables a distribution. */
export function useSetDistributionEnabled(where: RegionParams, id: string) {
  return useChange(
    (enabled: boolean) => cloudFront.setEnabled(where, id, enabled),
    distributionKeys.all(where),
  )
}

/**
 * Replaces the functions a distribution's default cache behavior runs. The
 * functions' status (ASSOCIATED or not) changes too, so their queries refetch.
 */
export function useSetDistributionFunctions(where: RegionParams, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (functions: DistributionFunctionAssociation[]) =>
      cloudFront.setDefaultBehaviorFunctions(where, id, functions),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: distributionKeys.all(where) })
      void qc.invalidateQueries({ queryKey: ["cloudfront", where, "functions"] })
    },
  })
}

/** Sets or removes the web ACL that protects a distribution. */
export function useSetDistributionWebAcl(where: RegionParams, id: string) {
  return useChange(
    (webAclId: string) => cloudFront.setWebAcl(where, id, webAclId),
    distributionKeys.all(where),
  )
}

/** A distribution's invalidations, refetched while any is still in progress. */
export function useDistributionInvalidations(where: RegionParams, id: string) {
  return useQuery({
    queryKey: distributionKeys.invalidations(where, id),
    queryFn: () => cloudFront.listInvalidations(where, id),
    refetchInterval: (q) =>
      q.state.data?.some((i) => i.status !== "Completed") ? distributionSettlingPollMs : false,
  })
}

/** The distributions and behaviors running a function. */
export function useDistributionsUsingFunction(where: RegionParams, functionArn: string) {
  return useQuery({
    queryKey: [...distributionKeys.all(where), "using", functionArn],
    queryFn: () => cloudFront.distributionsUsing(where, functionArn),
  })
}

/** A distribution's configuration as JSON, read when asked for. */
export function useDistributionConfigJson(where: RegionParams, id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...distributionKeys.one(where, id), "json"],
    queryFn: () => cloudFront.configJson(where, id),
    enabled,
  })
}

/** Creates an invalidation for the given paths. */
export function useCreateDistributionInvalidation(where: RegionParams, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (paths: string[]) => cloudFront.createInvalidation(where, id, paths),
    onSettled: () => qc.invalidateQueries({ queryKey: distributionKeys.invalidations(where, id) }),
  })
}

/** Every CloudFront Function's LIVE stage, for attaching to a cache behavior. */
export function useDistributionLiveFunctions(where: RegionParams) {
  return useQuery({
    queryKey: distributionKeys.liveFunctions(where),
    queryFn: () => cloudFront.listLiveFunctions(where),
  })
}

/** Every cache policy, for naming the ones cache behaviors use. */
export function useDistributionCachePolicies(where: RegionParams) {
  return useQuery({
    queryKey: distributionKeys.cachePolicies(where),
    queryFn: () => cloudFront.listCachePolicies(where),
  })
}
