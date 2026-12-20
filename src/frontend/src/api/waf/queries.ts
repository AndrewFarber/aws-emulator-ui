// WAF: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  type WafIpSet,
  type WafNewIpSet,
  type WafNewWebAcl,
  type WafScope,
  type WafWebAclRef,
  waf,
} from "./client"

const wafKeys = {
  all: (instance: string) => ["waf", instance] as const,
  webAcls: (instance: string, scope: WafScope) => ["waf", instance, "acls", scope] as const,
  webAcl: (instance: string, id: string) => ["waf", instance, "acl", id] as const,
  webAclJson: (instance: string, id: string) => ["waf", instance, "json", id] as const,
  associations: (instance: string, arn: string) =>
    ["waf", instance, "acl", "associations", arn] as const,
  samples: (instance: string, arn: string, metricName: string) =>
    ["waf", instance, "acl", "samples", arn, metricName] as const,
  managedRuleGroups: (instance: string, scope: WafScope) =>
    ["waf", instance, "managed", scope] as const,
  ipSets: (instance: string, scope: WafScope) => ["waf", instance, "ipsets", scope] as const,
}

/** A WAF change; every WAF view refetches once it settles. */
function useWafMutation<T, R>(instance: string, run: (vars: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSettled: () => qc.invalidateQueries({ queryKey: wafKeys.all(instance) }),
  })
}

/** Every web ACL in a scope. */
export function useWafWebAcls(instance: string, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.webAcls(instance, scope),
    queryFn: () => waf.listWebAcls(instance, scope),
  })
}

/** One web ACL, by its ID, in whichever scope holds it. */
export function useWafWebAcl(instance: string, id: string) {
  return useQuery({
    queryKey: wafKeys.webAcl(instance, id),
    queryFn: () => waf.getWebAcl(instance, id),
  })
}

/** Creates a web ACL; resolves to its ID. */
export function useCreateWafWebAcl(instance: string) {
  return useWafMutation(instance, (acl: WafNewWebAcl) => waf.createWebAcl(instance, acl))
}

export function useDeleteWafWebAcl(instance: string) {
  return useWafMutation(instance, (ref: WafWebAclRef) => waf.deleteWebAcl(instance, ref))
}

/** Adds a rule, or replaces the rule named in replacing. */
export function usePutWafRule(instance: string, ref: WafWebAclRef) {
  return useWafMutation(
    instance,
    ({ rule, replacing }: { rule: Record<string, unknown>; replacing?: string }) =>
      waf.putRule(instance, ref, rule, replacing),
  )
}

export function useSetWafRuleAction(instance: string, ref: WafWebAclRef) {
  return useWafMutation(instance, ({ name, action }: { name: string; action: string }) =>
    waf.setRuleAction(instance, ref, name, action),
  )
}

export function useMoveWafRule(instance: string, ref: WafWebAclRef) {
  return useWafMutation(instance, ({ name, delta }: { name: string; delta: -1 | 1 }) =>
    waf.moveRule(instance, ref, name, delta),
  )
}

/** The whole web ACL as JSON, read when asked for. */
export function useWafWebAclJson(instance: string, ref: WafWebAclRef, enabled: boolean) {
  return useQuery({
    queryKey: wafKeys.webAclJson(instance, ref.id),
    queryFn: () => waf.webAclJson(instance, ref),
    enabled,
  })
}

export function useDeleteWafRule(instance: string, ref: WafWebAclRef) {
  return useWafMutation(instance, (name: string) => waf.deleteRule(instance, ref, name))
}

/** The managed rule groups a web ACL in a scope can run. */
export function useWafManagedRuleGroups(instance: string, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.managedRuleGroups(instance, scope),
    queryFn: () => waf.listManagedRuleGroups(instance, scope),
  })
}

/** The resources a web ACL is in front of. */
export function useWafAssociations(instance: string, arn: string) {
  return useQuery({
    queryKey: wafKeys.associations(instance, arn),
    queryFn: () => waf.listAssociations(instance, arn),
  })
}

export function useAssociateWafWebAcl(instance: string, aclArn: string) {
  return useWafMutation(instance, (resourceArn: string) =>
    waf.associate(instance, aclArn, resourceArn),
  )
}

export function useDisassociateWafWebAcl(instance: string) {
  return useWafMutation(instance, (resourceArn: string) => waf.disassociate(instance, resourceArn))
}

/** The requests sampled for one metric name over the last three hours. */
export function useWafSampledRequests(
  instance: string,
  acl: { scope: WafScope; arn: string },
  metricName: string,
) {
  return useQuery({
    queryKey: wafKeys.samples(instance, acl.arn, metricName),
    queryFn: () => waf.sampledRequests(instance, acl, metricName),
  })
}

/** Every IP set in a scope, with its addresses. */
export function useWafIpSets(instance: string, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.ipSets(instance, scope),
    queryFn: () => waf.listIpSets(instance, scope),
  })
}

/** Creates an IP set; resolves to its ID. */
export function useCreateWafIpSet(instance: string) {
  return useWafMutation(instance, (ipSet: WafNewIpSet) => waf.createIpSet(instance, ipSet))
}

export function useSetWafIpSetAddresses(instance: string) {
  return useWafMutation(
    instance,
    ({ ipSet, addresses }: { ipSet: WafIpSet; addresses: string[] }) =>
      waf.setIpSetAddresses(instance, ipSet, addresses),
  )
}

export function useDeleteWafIpSet(instance: string) {
  return useWafMutation(instance, (ipSet: WafIpSet) => waf.deleteIpSet(instance, ipSet))
}
