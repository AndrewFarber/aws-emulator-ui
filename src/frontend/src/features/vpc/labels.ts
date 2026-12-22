// How VPC values read in tables and forms.

import type { VpcDeleteStep, VpcRuleProtocol } from "@/api/vpc/client"

/** Each protocol a rule can name, as the rule form and tables call it. */
export const protocolLabels: Record<VpcRuleProtocol, string> = {
  tcp: "TCP",
  udp: "UDP",
  icmp: "ICMP",
  "-1": "All traffic",
}

/** A rule's protocol in words; EC2 can also return a protocol number, shown as is. */
export function protocolLabel(protocol: string): string {
  return protocolLabels[protocol as VpcRuleProtocol] ?? protocol
}

/** A rule's ports: one port, a range, or "All" when it covers every port. */
export function portsLabel(rule: { protocol: string; fromPort: number; toPort: number }): string {
  if (rule.protocol === "-1" || rule.fromPort === -1) return "All"
  if (rule.fromPort === rule.toPort) return String(rule.fromPort)
  return `${rule.fromPort}–${rule.toPort}`
}

/** On or Off, for a yes-or-no setting. */
export function onOff(value: boolean): string {
  return value ? "On" : "Off"
}

/** What each step of a VPC delete says while it runs. */
export const deleteStepLabels: Record<VpcDeleteStep, string> = {
  subnets: "Deleting subnets…",
  routeTables: "Deleting route tables…",
  internetGateways: "Detaching and deleting internet gateways…",
  securityGroups: "Deleting security groups…",
  vpc: "Deleting the VPC…",
}
