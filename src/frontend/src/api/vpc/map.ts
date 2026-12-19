// VPC: EC2's outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { EC2, Jsonified } from "../sdk"
import type {
  Vpc,
  VpcInternetGateway,
  VpcRoute,
  VpcRouteTable,
  VpcSecurityGroup,
  VpcSecurityGroupRule,
  VpcSubnet,
} from "./client"

// The parts of EC2's outputs the UI reads, as they cross in a call.
type Ec2Tag = Jsonified<EC2.Tag>
type Ec2Vpc = Jsonified<EC2.Vpc>
type Ec2Subnet = Jsonified<EC2.Subnet>
type Ec2Route = Jsonified<EC2.Route>
type Ec2RouteTable = Jsonified<EC2.RouteTable>
type Ec2InternetGateway = Jsonified<EC2.InternetGateway>
type Ec2IpPermission = Jsonified<EC2.IpPermission>
type Ec2SecurityGroup = Jsonified<EC2.SecurityGroup>
type Ec2SecurityGroupRule = Jsonified<EC2.SecurityGroupRule>

/** A VPC's two DNS attributes, which DescribeVpcAttribute reads one at a time. */
export type VpcDnsAttributes = { dnsHostnames: boolean; dnsSupport: boolean }

/** The value of a resource's Name tag, or "" without one. */
export function nameTag(tags: Ec2Tag[] | undefined): string {
  const tag = (tags ?? []).find((t) => t.Key === "Name")
  return tag?.Value ?? ""
}

/** The stack a resource came from: the tag CloudFormation puts on what it creates. */
export function stackTag(tags: Ec2Tag[] | undefined): string | undefined {
  const tag = (tags ?? []).find((t) => t.Key === "aws:cloudformation:stack-name")
  return tag?.Value || undefined
}

/** A VPC with its DNS attributes; its CIDR blocks are the primary one, then the associated others. */
export function toVpc(v: Ec2Vpc, dns: VpcDnsAttributes): Vpc {
  const vpcId = v.VpcId ?? ""
  const cidr = v.CidrBlock ?? ""
  const associated = (v.CidrBlockAssociationSet ?? []).filter(
    (a) => a.CidrBlockState?.State === "associated",
  )
  const secondary = associated.map((a) => a.CidrBlock ?? "").filter((c) => c !== cidr)
  return {
    id: vpcId,
    name: nameTag(v.Tags),
    cidr,
    cidrs: [cidr, ...secondary],
    isDefault: v.IsDefault ?? false,
    state: v.State ?? "",
    dnsHostnames: dns.dnsHostnames,
    dnsSupport: dns.dnsSupport,
    ...withStack(v.Tags),
  }
}

/** One subnet of DescribeSubnets. */
export function toVpcSubnet(s: Ec2Subnet): VpcSubnet {
  return {
    id: s.SubnetId ?? "",
    name: nameTag(s.Tags),
    cidr: s.CidrBlock ?? "",
    availabilityZone: s.AvailabilityZone ?? "",
    availableIps: s.AvailableIpAddressCount ?? 0,
    mapPublicIp: s.MapPublicIpOnLaunch ?? false,
    ...withStack(s.Tags),
  }
}

/** { stack } when the tags name one, else nothing, so plain resources keep their shape. */
function withStack(tags: Ec2Tag[] | undefined): { stack?: string } {
  const stack = stackTag(tags)
  return stack ? { stack } : {}
}

/** Where a route sends traffic: the first of its next-hop members that is set. */
export function routeNextHop(r: Ec2Route): string {
  const hops = [
    r.GatewayId,
    r.NatGatewayId,
    r.TransitGatewayId,
    r.VpcPeeringConnectionId,
    r.NetworkInterfaceId,
    r.InstanceId,
    r.EgressOnlyInternetGatewayId,
    r.CarrierGatewayId,
    r.LocalGatewayId,
  ]
  return hops.find((hop) => hop) ?? "—"
}

/** One route of a route table. */
export function toVpcRoute(r: Ec2Route): VpcRoute {
  const destination = r.DestinationCidrBlock ?? r.DestinationIpv6CidrBlock
  const nextHop = routeNextHop(r)
  return {
    destination: destination ?? r.DestinationPrefixListId ?? "—",
    nextHop,
    state: r.State ?? "",
    origin: r.Origin ?? "",
    // DeleteRoute takes a CIDR block; the local route and propagated ones aren't ours to delete.
    deletable: Boolean(destination) && nextHop !== "local" && r.Origin === "CreateRoute",
  }
}

/** One route table of DescribeRouteTables; it is the main one when an association says so. */
export function toVpcRouteTable(t: Ec2RouteTable): VpcRouteTable {
  const associations = (t.Associations ?? []).map((a) => ({
    id: a.RouteTableAssociationId ?? "",
    subnetId: a.SubnetId ?? undefined,
    main: a.Main ?? false,
  }))
  return {
    id: t.RouteTableId ?? "",
    name: nameTag(t.Tags),
    main: associations.some((a) => a.main),
    associations,
    routes: (t.Routes ?? []).map(toVpcRoute),
  }
}

/** One internet gateway of DescribeInternetGateways. */
export function toVpcInternetGateway(g: Ec2InternetGateway): VpcInternetGateway {
  return {
    id: g.InternetGatewayId ?? "",
    name: nameTag(g.Tags),
    attachedVpcs: (g.Attachments ?? []).map((a) => a.VpcId ?? ""),
  }
}

/** How many rules a list of permissions holds: one per CIDR block, group or prefix list. */
export function countRules(permissions: Ec2IpPermission[] | undefined): number {
  let count = 0
  for (const p of permissions ?? []) {
    count += (p.IpRanges ?? []).length
    count += (p.Ipv6Ranges ?? []).length
    count += (p.PrefixListIds ?? []).length
    count += (p.UserIdGroupPairs ?? []).length
  }
  return count
}

/** One security group of DescribeSecurityGroups, with its rule counts. */
export function toVpcSecurityGroup(g: Ec2SecurityGroup): VpcSecurityGroup {
  return {
    id: g.GroupId ?? "",
    name: g.GroupName ?? "",
    description: g.Description ?? "",
    vpcId: g.VpcId ?? "",
    isDefault: g.GroupName === "default",
    inboundRules: countRules(g.IpPermissions),
    outboundRules: countRules(g.IpPermissionsEgress),
  }
}

/** One rule of DescribeSecurityGroupRules; its peer is whichever of its sources is set. */
export function toVpcSecurityGroupRule(r: Ec2SecurityGroupRule): VpcSecurityGroupRule {
  const group = r.ReferencedGroupInfo?.GroupId
  const peer = r.CidrIpv4 ?? r.CidrIpv6 ?? r.PrefixListId ?? group ?? "—"
  return {
    id: r.SecurityGroupRuleId ?? "",
    egress: r.IsEgress ?? false,
    protocol: r.IpProtocol ?? "",
    fromPort: r.FromPort ?? -1,
    toPort: r.ToPort ?? -1,
    peer,
    description: r.Description ?? "",
  }
}
