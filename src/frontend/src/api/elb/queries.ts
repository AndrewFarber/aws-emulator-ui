// Elastic Load Balancing v2: TanStack Query hooks for its console, and their query keys.

import { useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { elb } from "./client"
import type { Rule } from "./map"

const elbKeys = {
  all: (where: RegionParams) => ["elb", where] as const,
  loadBalancers: (where: RegionParams) => ["elb", where, "load-balancers"] as const,
  listeners: (where: RegionParams, arn: string) => ["elb", where, "listeners", arn] as const,
  rules: (where: RegionParams, arn: string) => ["elb", where, "rules", arn] as const,
  groups: (where: RegionParams) => ["elb", where, "groups"] as const,
  health: (where: RegionParams, arn: string) => ["elb", where, "health", arn] as const,
}

/** How often target health is read again: health checks change it on their own. */
const healthPollMs = 5_000

export function useLoadBalancers(where: RegionParams) {
  return useQuery({
    queryKey: elbKeys.loadBalancers(where),
    queryFn: () => elb.loadBalancers(where),
    // A new load balancer is provisioning for a moment.
    refetchInterval: (q) => (q.state.data?.some((l) => l.state === "provisioning") ? 1_000 : false),
  })
}

export function useListeners(where: RegionParams, lbArn: string | undefined) {
  return useQuery({
    queryKey: elbKeys.listeners(where, lbArn ?? ""),
    queryFn: () => elb.listeners(where, lbArn ?? ""),
    enabled: lbArn !== undefined,
  })
}

export function useRules(where: RegionParams, listenerArn: string) {
  return useQuery({
    queryKey: elbKeys.rules(where, listenerArn),
    queryFn: () => elb.rules(where, listenerArn),
  })
}

export function useTargetGroups(where: RegionParams) {
  return useQuery({ queryKey: elbKeys.groups(where), queryFn: () => elb.targetGroups(where) })
}

/** A target group's targets and their health, read again every 5 s. */
export function useTargetHealth(where: RegionParams, groupArn: string) {
  return useQuery({
    queryKey: elbKeys.health(where, groupArn),
    queryFn: () => elb.health(where, groupArn),
    refetchInterval: healthPollMs,
  })
}

export function useSwapPriorities(where: RegionParams, listenerArn: string) {
  return useChange(
    ({ a, b }: { a: Rule; b: Rule }) => elb.swapPriorities(where, a, b),
    elbKeys.rules(where, listenerArn),
  )
}

export function useDeleteRule(where: RegionParams, listenerArn: string) {
  return useChange((arn: string) => elb.deleteRule(where, arn), elbKeys.rules(where, listenerArn))
}

export function useRegisterTarget(where: RegionParams, groupArn: string) {
  return useChange(
    ({ id, port }: { id: string; port?: number }) => elb.register(where, groupArn, id, port),
    elbKeys.health(where, groupArn),
  )
}

export function useDeregisterTarget(where: RegionParams, groupArn: string) {
  return useChange(
    ({ id, port }: { id: string; port?: number }) => elb.deregister(where, groupArn, id, port),
    elbKeys.health(where, groupArn),
  )
}

export function useAttributes(where: RegionParams, lbArn: string) {
  return useQuery({
    queryKey: [...elbKeys.all(where), "attributes", lbArn] as const,
    queryFn: () => elb.attributes(where, lbArn),
  })
}

export function useTags(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: [...elbKeys.all(where), "tags", arn] as const,
    queryFn: () => elb.tags(where, arn),
  })
}

export function useDeleteLoadBalancer(where: RegionParams) {
  return useChange((arn: string) => elb.deleteLoadBalancer(where, arn), elbKeys.all(where))
}

export function useDeleteTargetGroup(where: RegionParams) {
  return useChange((arn: string) => elb.deleteTargetGroup(where, arn), elbKeys.groups(where))
}
