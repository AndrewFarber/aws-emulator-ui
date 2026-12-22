// Elastic Load Balancing v2: its calls through the engine, with the AWS SDK's own types.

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
function elbCall<Input, Output>(instance: string, operation: string, input: Jsonified<Input>) {
  return sdkCall<Input, Output>(instance, "elasticloadbalancingv2", operation, input)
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
  async loadBalancers(instance: string): Promise<LoadBalancer[]> {
    const items = await allPages(async (marker) => {
      const out = await elbCall<ELB.DescribeLoadBalancersInput, ELB.DescribeLoadBalancersOutput>(
        instance,
        "DescribeLoadBalancers",
        marker ? { Marker: marker } : {},
      )
      return { items: out.LoadBalancers ?? [], next: out.NextMarker }
    })
    return items.map(loadBalancer).sort((a, b) => a.name.localeCompare(b.name))
  },

  async listeners(instance: string, lbArn: string): Promise<Listener[]> {
    const items = await allPages(async (marker) => {
      const out = await elbCall<ELB.DescribeListenersInput, ELB.DescribeListenersOutput>(
        instance,
        "DescribeListeners",
        { LoadBalancerArn: lbArn, ...(marker && { Marker: marker }) },
      )
      return { items: out.Listeners ?? [], next: out.NextMarker }
    })
    return items.map(listener).sort((a, b) => a.port - b.port)
  },

  async rules(instance: string, listenerArn: string): Promise<Rule[]> {
    const items = await allPages(async (marker) => {
      const out = await elbCall<ELB.DescribeRulesInput, ELB.DescribeRulesOutput>(
        instance,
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
  async swapPriorities(instance: string, a: Rule, b: Rule): Promise<void> {
    await elbCall<ELB.SetRulePrioritiesInput, ELB.SetRulePrioritiesOutput>(
      instance,
      "SetRulePriorities",
      {
        RulePriorities: [
          { RuleArn: a.arn, Priority: Number(b.priority) },
          { RuleArn: b.arn, Priority: Number(a.priority) },
        ],
      },
    )
  },

  async deleteRule(instance: string, arn: string): Promise<void> {
    await elbCall<ELB.DeleteRuleInput, ELB.DeleteRuleOutput>(instance, "DeleteRule", {
      RuleArn: arn,
    })
  },

  async targetGroups(instance: string): Promise<TargetGroup[]> {
    const items = await allPages(async (marker) => {
      const out = await elbCall<ELB.DescribeTargetGroupsInput, ELB.DescribeTargetGroupsOutput>(
        instance,
        "DescribeTargetGroups",
        marker ? { Marker: marker } : {},
      )
      return { items: out.TargetGroups ?? [], next: out.NextMarker }
    })
    return items.map(targetGroup).sort((a, b) => a.name.localeCompare(b.name))
  },

  async health(instance: string, groupArn: string): Promise<TargetHealth[]> {
    const out = await elbCall<ELB.DescribeTargetHealthInput, ELB.DescribeTargetHealthOutput>(
      instance,
      "DescribeTargetHealth",
      { TargetGroupArn: groupArn },
    )
    return (out.TargetHealthDescriptions ?? []).map(targetHealth)
  },

  async register(instance: string, groupArn: string, id: string, port?: number): Promise<void> {
    await elbCall<ELB.RegisterTargetsInput, ELB.RegisterTargetsOutput>(
      instance,
      "RegisterTargets",
      {
        TargetGroupArn: groupArn,
        Targets: [{ Id: id, ...(port !== undefined && { Port: port }) }],
      },
    )
  },

  async deregister(instance: string, groupArn: string, id: string, port?: number): Promise<void> {
    await elbCall<ELB.DeregisterTargetsInput, ELB.DeregisterTargetsOutput>(
      instance,
      "DeregisterTargets",
      {
        TargetGroupArn: groupArn,
        Targets: [{ Id: id, ...(port !== undefined && { Port: port }) }],
      },
    )
  },

  async attributes(instance: string, lbArn: string) {
    const out = await elbCall<
      ELB.DescribeLoadBalancerAttributesInput,
      ELB.DescribeLoadBalancerAttributesOutput
    >(instance, "DescribeLoadBalancerAttributes", { LoadBalancerArn: lbArn })
    return attributes(out.Attributes ?? [])
  },

  async tags(instance: string, arn: string): Promise<{ key: string; value: string }[]> {
    const out = await elbCall<ELB.DescribeTagsInput, ELB.DescribeTagsOutput>(
      instance,
      "DescribeTags",
      {
        ResourceArns: [arn],
      },
    )
    return (out.TagDescriptions?.[0]?.Tags ?? [])
      .map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key))
  },

  async deleteLoadBalancer(instance: string, arn: string): Promise<void> {
    await elbCall<ELB.DeleteLoadBalancerInput, ELB.DeleteLoadBalancerOutput>(
      instance,
      "DeleteLoadBalancer",
      {
        LoadBalancerArn: arn,
      },
    )
  },

  async deleteTargetGroup(instance: string, arn: string): Promise<void> {
    await elbCall<ELB.DeleteTargetGroupInput, ELB.DeleteTargetGroupOutput>(
      instance,
      "DeleteTargetGroup",
      {
        TargetGroupArn: arn,
      },
    )
  },
}
