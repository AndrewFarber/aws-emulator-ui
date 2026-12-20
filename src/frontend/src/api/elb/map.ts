// Elastic Load Balancing v2: outputs, as they cross in a call, in the shapes
// the console works with. Plain functions, no React, so `just test-web` tests
// them under plain Node.

import type { ElasticLoadBalancingV2 as ELB, Jsonified } from "../sdk"
import type { RuleCondition } from "./routing"

export type LoadBalancer = {
  arn: string
  name: string
  /** application, network or gateway. */
  type: string
  scheme: string
  /** provisioning, active, active_impaired or failed. */
  state: string
  /** On this release, 127.0.0.1:<port>: where it listens on this machine. */
  dnsName: string
  vpc?: string
  zones: string[]
  created?: string
}

export function loadBalancer(l: Jsonified<ELB.LoadBalancer>): LoadBalancer {
  return {
    arn: l.LoadBalancerArn ?? "",
    name: l.LoadBalancerName ?? "",
    type: l.Type ?? "application",
    scheme: l.Scheme ?? "",
    state: l.State?.Code ?? "",
    dnsName: l.DNSName ?? "",
    ...(l.VpcId && { vpc: l.VpcId }),
    zones: (l.AvailabilityZones ?? []).map((z) => z.ZoneName ?? ""),
    ...(l.CreatedTime !== undefined && { created: l.CreatedTime }),
  }
}

/** What a listener's rule does. */
export type Action =
  | { kind: "forward"; groups: { arn: string; weight?: number }[] }
  | { kind: "redirect"; status: string; to: string }
  | { kind: "fixed-response"; status: string; contentType?: string; body?: string }
  | { kind: "other"; type: string }

export function action(a: Jsonified<ELB.Action>): Action {
  if (a.Type === "forward") {
    const weighted = a.ForwardConfig?.TargetGroups ?? []
    const groups =
      weighted.length > 0
        ? weighted.map((g) => ({
            arn: g.TargetGroupArn ?? "",
            ...(g.Weight !== undefined && { weight: g.Weight }),
          }))
        : [{ arn: a.TargetGroupArn ?? "" }]
    return { kind: "forward", groups }
  }
  if (a.Type === "redirect") {
    const r = a.RedirectConfig
    const to = `${r?.Protocol ?? "#{protocol}"}://${r?.Host ?? "#{host}"}:${r?.Port ?? "#{port}"}${r?.Path ?? "/#{path}"}${r?.Query ? `?${r.Query}` : ""}`
    return { kind: "redirect", status: (r?.StatusCode ?? "HTTP_301").replace("HTTP_", ""), to }
  }
  if (a.Type === "fixed-response") {
    const f = a.FixedResponseConfig
    return {
      kind: "fixed-response",
      status: f?.StatusCode ?? "",
      ...(f?.ContentType && { contentType: f.ContentType }),
      ...(f?.MessageBody && { body: f.MessageBody }),
    }
  }
  return { kind: "other", type: a.Type ?? "" }
}

export type Rule = {
  arn: string
  /** A number as text, or "default". */
  priority: string
  isDefault: boolean
  conditions: RuleCondition[]
  /** Its last action is the one that answers; authenticate actions come before it. */
  action: Action
}

export function rule(r: Jsonified<ELB.Rule>): Rule {
  const actions = [...(r.Actions ?? [])].sort((a, b) => (a.Order ?? 0) - (b.Order ?? 0))
  const last = actions.at(-1)
  return {
    arn: r.RuleArn ?? "",
    priority: r.Priority ?? "default",
    isDefault: r.IsDefault ?? false,
    conditions: r.Conditions ?? [],
    action: last ? action(last) : { kind: "other", type: "none" },
  }
}

export type Listener = { arn: string; port: number; protocol: string }

export function listener(l: Jsonified<ELB.Listener>): Listener {
  return { arn: l.ListenerArn ?? "", port: l.Port ?? 0, protocol: l.Protocol ?? "" }
}

export type TargetGroup = {
  arn: string
  name: string
  /** instance, ip, lambda or alb. */
  targetType: string
  protocol?: string
  port?: number
  vpc?: string
  healthCheck: { enabled: boolean; path?: string; matcher?: string; interval?: number }
  loadBalancers: string[]
}

export function targetGroup(g: Jsonified<ELB.TargetGroup>): TargetGroup {
  return {
    arn: g.TargetGroupArn ?? "",
    name: g.TargetGroupName ?? "",
    targetType: g.TargetType ?? "instance",
    ...(g.Protocol && { protocol: g.Protocol }),
    ...(g.Port !== undefined && { port: g.Port }),
    ...(g.VpcId && { vpc: g.VpcId }),
    healthCheck: {
      enabled: g.HealthCheckEnabled ?? true,
      ...(g.HealthCheckPath && { path: g.HealthCheckPath }),
      ...(g.Matcher?.HttpCode && { matcher: g.Matcher.HttpCode }),
      ...(g.HealthCheckIntervalSeconds !== undefined && { interval: g.HealthCheckIntervalSeconds }),
    },
    loadBalancers: g.LoadBalancerArns ?? [],
  }
}

export type TargetHealth = {
  id: string
  port?: number
  /** initial, healthy, unhealthy, unused, draining or unavailable. */
  state: string
  reason?: string
  description?: string
}

export function targetHealth(t: Jsonified<ELB.TargetHealthDescription>): TargetHealth {
  return {
    id: t.Target?.Id ?? "",
    ...(t.Target?.Port !== undefined && { port: t.Target.Port }),
    state: t.TargetHealth?.State ?? "",
    ...(t.TargetHealth?.Reason && { reason: t.TargetHealth.Reason }),
    ...(t.TargetHealth?.Description && { description: t.TargetHealth.Description }),
  }
}

/** What a health reason code means, in words. */
const reasons: Record<string, string> = {
  "Elb.RegistrationInProgress": "being registered",
  "Elb.InitialHealthChecking": "first health checks running",
  "Target.ResponseCodeMismatch": "health check answered with the wrong status",
  "Target.Timeout": "health check timed out",
  "Target.FailedHealthChecks": "failed its health checks",
  "Target.NotRegistered": "not registered",
  "Target.NotInUse": "no listener sends to its group",
  "Target.InvalidState": "stopped or not running",
  "Target.IpUnusable": "its IP can't be used",
  "Target.DeregistrationInProgress": "draining",
  "Target.HealthCheckDisabled": "health checks are off",
  "Elb.InternalError": "load balancer error",
}

export function reasonLabel(reason: string | undefined): string | undefined {
  return reason ? (reasons[reason] ?? reason) : undefined
}

/** Health counts by state, for a group's summary: "1 healthy, 2 unhealthy". */
export function healthSummary(targets: TargetHealth[]): string {
  if (targets.length === 0) return "no targets"
  const counts = new Map<string, number>()
  for (const t of targets) counts.set(t.state, (counts.get(t.state) ?? 0) + 1)
  return [...counts].map(([state, n]) => `${n} ${state}`).join(", ")
}

/** A load balancer's address on this machine, for an HTTP listener: http://127.0.0.1:37869. */
export function listenerUrl(dnsName: string, l: Listener): string {
  const scheme = l.protocol === "HTTPS" ? "https" : "http"
  return `${scheme}://${dnsName}`
}

/** Attributes as pairs, sorted by key. */
export function attributes(
  list: Jsonified<ELB.LoadBalancerAttribute>[],
): { key: string; value: string }[] {
  return list
    .map((a) => ({ key: a.Key ?? "", value: a.Value ?? "" }))
    .sort((a, b) => a.key.localeCompare(b.key))
}
