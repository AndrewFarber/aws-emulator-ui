// Elastic Load Balancing v2: its calls through the engine, with the AWS SDK's own types.

import type { RegionParams } from "@/api/types"
import { sdkCall } from "../client"
import type { ElasticLoadBalancingV2 as ELB, Jsonified } from "../sdk"
import {
  attributes,
  type Listener,
  type LoadBalancer,
  listener,
  loadBalancer,
  type Rule,
  rule,
  type TargetGroup,
  type TargetHealth,
  targetGroup,
  targetHealth,
} from "./map"

/** One ELBv2 call, its input and output typed by the SDK. */
function elbCall<Input, Output>(where: RegionParams, operation: string, input: Jsonified<Input>) {
  return sdkCall<Input, Output>(where, "elasticloadbalancingv2", operation, input)
}

/** Reads every page of a Describe call that pages by Marker. */
async function allPages<Item>(
  read: (marker: string | undefined) => Promise<{ items: Item[]; next?: string }>,
): Promise<Item[]> {
  const items: Item[] = []
  let marker: string | undefined
  do {
    const page = await read(marker)
    items.push(...page.items)
    marker = page.next
  } while (marker)
  return items
}

export const elb = {
  async loadBalancers(where: RegionParams): Promise<LoadBalancer[]> {
    const items = await allPages(async (marker) => {
      const out = await elbCall<ELB.DescribeLoadBalancersInput, ELB.DescribeLoadBalancersOutput>(
        where,
        "DescribeLoadBalancers",
        marker ? { Marker: marker } : {},
      )
      return { items: out.LoadBalancers ?? [], next: out.NextMarker }
    })
    return items.map(loadBalancer).sort((a, b) => a.name.localeCompare(b.name))
  },

  async listeners(where: RegionParams, lbArn: string): Promise<Listener[]> {
    const items = await allPages(async (marker) => {
      const out = await elbCall<ELB.DescribeListenersInput, ELB.DescribeListenersOutput>(
        where,
        "DescribeListeners",
        { LoadBalancerArn: lbArn, ...(marker && { Marker: marker }) },
      )
      return { items: out.Listeners ?? [], next: out.NextMarker }
    })
    return items.map(listener).sort((a, b) => a.port - b.port)
  },

  async rules(where: RegionParams, listenerArn: string): Promise<Rule[]> {
    const items = await allPages(async (marker) => {
      const out = await elbCall<ELB.DescribeRulesInput, ELB.DescribeRulesOutput>(
        where,
        "DescribeRules",
        {
          ListenerArn: listenerArn,
          ...(marker && { Marker: marker }),
        },
      )
      return { items: out.Rules ?? [], next: out.NextMarker }
    })
    return items.map(rule)
  },

  /** Swaps two rules' priorities: a rule moves up or down past its neighbour. */
  async swapPriorities(where: RegionParams, a: Rule, b: Rule): Promise<void> {
    await elbCall<ELB.SetRulePrioritiesInput, ELB.SetRulePrioritiesOutput>(
      where,
      "SetRulePriorities",
      {
        RulePriorities: [
          { RuleArn: a.arn, Priority: Number(b.priority) },
          { RuleArn: b.arn, Priority: Number(a.priority) },
        ],
      },
    )
  },

  async deleteRule(where: RegionParams, arn: string): Promise<void> {
    await elbCall<ELB.DeleteRuleInput, ELB.DeleteRuleOutput>(where, "DeleteRule", {
      RuleArn: arn,
    })
  },

  async targetGroups(where: RegionParams): Promise<TargetGroup[]> {
    const items = await allPages(async (marker) => {
      const out = await elbCall<ELB.DescribeTargetGroupsInput, ELB.DescribeTargetGroupsOutput>(
        where,
        "DescribeTargetGroups",
        marker ? { Marker: marker } : {},
      )
      return { items: out.TargetGroups ?? [], next: out.NextMarker }
    })
    return items.map(targetGroup).sort((a, b) => a.name.localeCompare(b.name))
  },

  async health(where: RegionParams, groupArn: string): Promise<TargetHealth[]> {
    const out = await elbCall<ELB.DescribeTargetHealthInput, ELB.DescribeTargetHealthOutput>(
      where,
      "DescribeTargetHealth",
      { TargetGroupArn: groupArn },
    )
    return (out.TargetHealthDescriptions ?? []).map(targetHealth)
  },

  async register(where: RegionParams, groupArn: string, id: string, port?: number): Promise<void> {
    await elbCall<ELB.RegisterTargetsInput, ELB.RegisterTargetsOutput>(where, "RegisterTargets", {
      TargetGroupArn: groupArn,
      Targets: [{ Id: id, ...(port !== undefined && { Port: port }) }],
    })
  },

  async deregister(
    where: RegionParams,
    groupArn: string,
    id: string,
    port?: number,
  ): Promise<void> {
    await elbCall<ELB.DeregisterTargetsInput, ELB.DeregisterTargetsOutput>(
      where,
      "DeregisterTargets",
      {
        TargetGroupArn: groupArn,
        Targets: [{ Id: id, ...(port !== undefined && { Port: port }) }],
      },
    )
  },

  async attributes(where: RegionParams, lbArn: string) {
    const out = await elbCall<
      ELB.DescribeLoadBalancerAttributesInput,
      ELB.DescribeLoadBalancerAttributesOutput
    >(where, "DescribeLoadBalancerAttributes", { LoadBalancerArn: lbArn })
    return attributes(out.Attributes ?? [])
  },

  async tags(where: RegionParams, arn: string): Promise<{ key: string; value: string }[]> {
    const out = await elbCall<ELB.DescribeTagsInput, ELB.DescribeTagsOutput>(
      where,
      "DescribeTags",
      {
        ResourceArns: [arn],
      },
    )
    return (out.TagDescriptions?.[0]?.Tags ?? [])
      .map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key))
  },

  async deleteLoadBalancer(where: RegionParams, arn: string): Promise<void> {
    await elbCall<ELB.DeleteLoadBalancerInput, ELB.DeleteLoadBalancerOutput>(
      where,
      "DeleteLoadBalancer",
      {
        LoadBalancerArn: arn,
      },
    )
  },

  async deleteTargetGroup(where: RegionParams, arn: string): Promise<void> {
    await elbCall<ELB.DeleteTargetGroupInput, ELB.DeleteTargetGroupOutput>(
      where,
      "DeleteTargetGroup",
      {
        TargetGroupArn: arn,
      },
    )
  },
}
