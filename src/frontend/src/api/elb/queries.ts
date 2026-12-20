// Elastic Load Balancing v2: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { elb } from "./client"
import type { Rule } from "./map"

const elbKeys = {
  all: (instance: string) => ["elb", instance] as const,
  loadBalancers: (instance: string) => ["elb", instance, "load-balancers"] as const,
  listeners: (instance: string, arn: string) => ["elb", instance, "listeners", arn] as const,
  rules: (instance: string, arn: string) => ["elb", instance, "rules", arn] as const,
  groups: (instance: string) => ["elb", instance, "groups"] as const,
  health: (instance: string, arn: string) => ["elb", instance, "health", arn] as const,
}

/** How often target health is read again: health checks change it on their own. */
const healthPollMs = 5_000

export function useLoadBalancers(instance: string) {
  return useQuery({
    queryKey: elbKeys.loadBalancers(instance),
    queryFn: () => elb.loadBalancers(instance),
    // A new load balancer is provisioning for a moment.
    refetchInterval: (q) => (q.state.data?.some((l) => l.state === "provisioning") ? 1_000 : false),
  })
}

export function useListeners(instance: string, lbArn: string | undefined) {
  return useQuery({
    queryKey: elbKeys.listeners(instance, lbArn ?? ""),
    queryFn: () => elb.listeners(instance, lbArn ?? ""),
    enabled: lbArn !== undefined,
  })
}

export function useRules(instance: string, listenerArn: string) {
  return useQuery({
    queryKey: elbKeys.rules(instance, listenerArn),
    queryFn: () => elb.rules(instance, listenerArn),
  })
}

/** Every listener's rules, for the route tester. */
export function useAllRules(instance: string, listenerArns: string[]) {
  return useQueries({
    queries: listenerArns.map((arn) => ({
      queryKey: elbKeys.rules(instance, arn),
      queryFn: () => elb.rules(instance, arn),
    })),
  })
}

export function useTargetGroups(instance: string) {
  return useQuery({ queryKey: elbKeys.groups(instance), queryFn: () => elb.targetGroups(instance) })
}

/** A target group's targets and their health, read again every 5 s. */
export function useTargetHealth(instance: string, groupArn: string) {
  return useQuery({
    queryKey: elbKeys.health(instance, groupArn),
    queryFn: () => elb.health(instance, groupArn),
    refetchInterval: healthPollMs,
  })
}

export function useSwapPriorities(instance: string, listenerArn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ a, b }: { a: Rule; b: Rule }) => elb.swapPriorities(instance, a, b),
    onSettled: () => qc.invalidateQueries({ queryKey: elbKeys.rules(instance, listenerArn) }),
  })
}

export function useDeleteRule(instance: string, listenerArn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => elb.deleteRule(instance, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: elbKeys.rules(instance, listenerArn) }),
  })
}

export function useRegisterTarget(instance: string, groupArn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, port }: { id: string; port?: number }) =>
      elb.register(instance, groupArn, id, port),
    onSettled: () => qc.invalidateQueries({ queryKey: elbKeys.health(instance, groupArn) }),
  })
}

export function useDeregisterTarget(instance: string, groupArn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, port }: { id: string; port?: number }) =>
      elb.deregister(instance, groupArn, id, port),
    onSettled: () => qc.invalidateQueries({ queryKey: elbKeys.health(instance, groupArn) }),
  })
}

export function useAttributes(instance: string, lbArn: string) {
  return useQuery({
    queryKey: [...elbKeys.all(instance), "attributes", lbArn] as const,
    queryFn: () => elb.attributes(instance, lbArn),
  })
}

export function useTags(instance: string, arn: string) {
  return useQuery({
    queryKey: [...elbKeys.all(instance), "tags", arn] as const,
    queryFn: () => elb.tags(instance, arn),
  })
}

export function useDeleteLoadBalancer(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => elb.deleteLoadBalancer(instance, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: elbKeys.all(instance) }),
  })
}

export function useDeleteTargetGroup(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => elb.deleteTargetGroup(instance, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: elbKeys.groups(instance) }),
  })
}
