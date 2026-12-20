// CloudFront: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  cloudFront,
  type DistributionDeleteStep,
  type DistributionFunctionAssociation,
  type NewDistribution,
} from "./client"

const distributionKeys = {
  all: (instance: string) => ["cloudfront", instance, "distributions"] as const,
  list: (instance: string) => ["cloudfront", instance, "distributions", "list"] as const,
  one: (instance: string, id: string) => ["cloudfront", instance, "distributions", id] as const,
  invalidations: (instance: string, id: string) =>
    ["cloudfront", instance, "distributions", id, "invalidations"] as const,
  liveFunctions: (instance: string) =>
    ["cloudfront", instance, "distributions", "live-functions"] as const,
  cachePolicies: (instance: string) =>
    ["cloudfront", instance, "distributions", "cache-policies"] as const,
}

/** How often a view refetches while a change propagates; on an instance it takes moments. */
const distributionSettlingPollMs = 1_000

/** Every distribution, refetched while any change of one is still propagating. */
export function useDistributions(instance: string) {
  return useQuery({
    queryKey: distributionKeys.list(instance),
    queryFn: () => cloudFront.listDistributions(instance),
    refetchInterval: (q) =>
      q.state.data?.some((d) => d.status !== "Deployed") ? distributionSettlingPollMs : false,
  })
}

/** One distribution, refetched while its last change is still propagating. */
export function useDistribution(instance: string, id: string) {
  return useQuery({
    queryKey: distributionKeys.one(instance, id),
    queryFn: () => cloudFront.getDistribution(instance, id),
    refetchInterval: (q) =>
      q.state.data && q.state.data.status !== "Deployed" ? distributionSettlingPollMs : false,
  })
}

/** Any change to a distribution refreshes every distribution view of the instance. */
function useDistributionMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: distributionKeys.all(instance) }),
  })
}

/** Creates a distribution; resolves to its ID, and the bucket policy's error if it failed. */
export function useCreateDistribution(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (distribution: NewDistribution) =>
      cloudFront.createDistribution(instance, distribution),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: distributionKeys.all(instance) })
      // The bucket policy may have changed.
      void qc.invalidateQueries({ queryKey: ["s3", instance] })
    },
  })
}

/**
 * Disables a distribution if needed, waits until it is deployed, then deletes
 * it. Only the list is refetched: the deleted distribution's own views would only fail.
 */
export function useDeleteDistribution(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: { id: string; onStep: (step: DistributionDeleteStep) => void }) =>
      cloudFront.deleteDistribution(instance, args.id, args.onStep),
    onSettled: () => qc.invalidateQueries({ queryKey: distributionKeys.list(instance) }),
  })
}

/** Enables or disables a distribution. */
export function useSetDistributionEnabled(instance: string, id: string) {
  return useDistributionMutation(instance, (enabled: boolean) =>
    cloudFront.setEnabled(instance, id, enabled),
  )
}

/**
 * Replaces the functions a distribution's default cache behavior runs. The
 * functions' status (ASSOCIATED or not) changes too, so their queries refetch.
 */
export function useSetDistributionFunctions(instance: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (functions: DistributionFunctionAssociation[]) =>
      cloudFront.setDefaultBehaviorFunctions(instance, id, functions),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: distributionKeys.all(instance) })
      void qc.invalidateQueries({ queryKey: ["cloudfront", instance, "functions"] })
    },
  })
}

/** Sets or removes the web ACL that protects a distribution. */
export function useSetDistributionWebAcl(instance: string, id: string) {
  return useDistributionMutation(instance, (webAclId: string) =>
    cloudFront.setWebAcl(instance, id, webAclId),
  )
}

/** A distribution's invalidations, refetched while any is still in progress. */
export function useDistributionInvalidations(instance: string, id: string) {
  return useQuery({
    queryKey: distributionKeys.invalidations(instance, id),
    queryFn: () => cloudFront.listInvalidations(instance, id),
    refetchInterval: (q) =>
      q.state.data?.some((i) => i.status !== "Completed") ? distributionSettlingPollMs : false,
  })
}

/** The distributions and behaviors running a function. */
export function useDistributionsUsingFunction(instance: string, functionArn: string) {
  return useQuery({
    queryKey: [...distributionKeys.all(instance), "using", functionArn],
    queryFn: () => cloudFront.distributionsUsing(instance, functionArn),
  })
}

/** A distribution's configuration as JSON, read when asked for. */
export function useDistributionConfigJson(instance: string, id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...distributionKeys.one(instance, id), "json"],
    queryFn: () => cloudFront.configJson(instance, id),
    enabled,
  })
}

/** Creates an invalidation for the given paths. */
export function useCreateDistributionInvalidation(instance: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (paths: string[]) => cloudFront.createInvalidation(instance, id, paths),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: distributionKeys.invalidations(instance, id) }),
  })
}

/** Every CloudFront Function's LIVE stage, for attaching to a cache behavior. */
export function useDistributionLiveFunctions(instance: string) {
  return useQuery({
    queryKey: distributionKeys.liveFunctions(instance),
    queryFn: () => cloudFront.listLiveFunctions(instance),
  })
}

/** Every cache policy, for naming the ones cache behaviors use. */
export function useDistributionCachePolicies(instance: string) {
  return useQuery({
    queryKey: distributionKeys.cachePolicies(instance),
    queryFn: () => cloudFront.listCachePolicies(instance),
  })
}
