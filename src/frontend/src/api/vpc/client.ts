// VPC: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { EC2, Jsonified } from "../sdk"
import {
  toVpc,
  toVpcInternetGateway,
  toVpcRouteTable,
  toVpcSecurityGroup,
  toVpcSecurityGroupRule,
  toVpcSubnet,
} from "./map"

/** EC2's service ID; VPC networking is part of EC2's API. */
const ec2Service = "ec2"

/** A VPC as the list and its page show it. dnsHostnames and dnsSupport come from DescribeVpcAttribute. */
export type Vpc = {
  id: string
  name: string
  /** The primary IPv4 CIDR block. */
  cidr: string
  /** Every associated IPv4 CIDR block, the primary one first. */
  cidrs: string[]
  isDefault: boolean
  state: string
  dnsHostnames: boolean
  dnsSupport: boolean
  /** The CloudFormation stack that made it (its aws:cloudformation:stack-name tag). */
  stack?: string
}

/** A subnet: a range of a VPC's addresses in one availability zone. */
export type VpcSubnet = {
  id: string
  name: string
  cidr: string
  availabilityZone: string
  availableIps: number
  /** Whether network interfaces launched in it get a public IPv4 address. */
  mapPublicIp: boolean
  /** The CloudFormation stack that made it (its aws:cloudformation:stack-name tag). */
  stack?: string
}

/** One route: where traffic for a destination goes next. */
export type VpcRoute = {
  /** An IPv4 or IPv6 CIDR block, or a prefix list ID. */
  destination: string
  /** What the route sends traffic to: "local", a gateway ID, and so on. */
  nextHop: string
  state: string
  origin: string
  /** Only a route someone created can be deleted; the VPC's local route can't. */
  deletable: boolean
}

/** A route table's link to a subnet, or the main mark that makes it the VPC's default. */
export type VpcRouteTableAssociation = {
  id: string
  /** Missing on the main association, which applies to every subnet without its own. */
  subnetId?: string
  main: boolean
}

/** A route table and its routes. */
export type VpcRouteTable = {
  id: string
  name: string
  main: boolean
  associations: VpcRouteTableAssociation[]
  routes: VpcRoute[]
}

/** An internet gateway and the VPCs it's attached to. */
export type VpcInternetGateway = {
  id: string
  name: string
  attachedVpcs: string[]
}

/** A security group, with how many inbound and outbound rules it has. */
export type VpcSecurityGroup = {
  id: string
  name: string
  description: string
  vpcId: string
  /** The group named "default" that every VPC has; EC2 won't delete it. */
  isDefault: boolean
  inboundRules: number
  outboundRules: number
}

/** One security group rule, inbound or outbound. */
export type VpcSecurityGroupRule = {
  id: string
  egress: boolean
  /** tcp, udp, icmp, or -1 for every protocol. */
  protocol: string
  /** -1 for icmp's every type, and for every protocol. */
  fromPort: number
  toPort: number
  /** The source (inbound) or destination (outbound): a CIDR block, a group or a prefix list. */
  peer: string
  description: string
}

/** The protocols a new rule offers; "-1" is every protocol. */
export const vpcRuleProtocols = ["tcp", "udp", "icmp", "-1"] as const

export type VpcRuleProtocol = (typeof vpcRuleProtocols)[number]

/** What the add rule form writes. icmp and every protocol take no ports. */
export type VpcNewRule = {
  egress: boolean
  protocol: VpcRuleProtocol
  fromPort?: number
  toPort?: number
  /** A CIDR block, or with peerIsGroup a security group ID. */
  peer: string
  peerIsGroup: boolean
  description?: string
}

/** What the VPC delete is doing while it removes the VPC's contents first. */
export type VpcDeleteStep =
  | "subnets"
  | "routeTables"
  | "internetGateways"
  | "securityGroups"
  | "vpc"

/** A TagSpecifications entry that names a new resource, or nothing for an empty name. */
function nameTagSpecifications(
  resourceType: EC2.ResourceType,
  name: string,
): { TagSpecifications?: Jsonified<EC2.TagSpecification>[] } {
  if (!name) return {}
  const tags = [{ Key: "Name", Value: name }]
  return { TagSpecifications: [{ ResourceType: resourceType, Tags: tags }] }
}

/** A filter on one field, e.g. vpc-id. */
function ec2Filter(name: string, value: string): EC2.Filter {
  return { Name: name, Values: [value] }
}

/** One page of an EC2 Describe operation: its items, and the token for the next page. */
type Ec2Page<Item> = { items?: Item[]; nextToken?: string }

/**
 * Reads every page of an EC2 Describe operation and returns all their items.
 * readPage calls the operation with the given NextToken member (none for the
 * first page) and picks out the page's items and next token.
 */
async function describeAll<Item>(
  readPage: (next: { NextToken?: string }) => Promise<Ec2Page<Item>>,
): Promise<Item[]> {
  const items: Item[] = []
  let token: string | undefined
  do {
    const page = await readPage(token ? { NextToken: token } : {})
    items.push(...(page.items ?? []))
    token = page.nextToken ?? undefined
  } while (token)
  return items
}

/** Reads one boolean attribute of a VPC: enableDnsHostnames or enableDnsSupport. */
async function vpcAttribute(
  instance: string,
  vpcId: string,
  attribute: "enableDnsHostnames" | "enableDnsSupport",
): Promise<boolean> {
  const output = await sdkCall<EC2.DescribeVpcAttributeRequest, EC2.DescribeVpcAttributeResult>(
    instance,
    ec2Service,
    "DescribeVpcAttribute",
    { VpcId: vpcId, Attribute: attribute },
  )
  const value = output.EnableDnsHostnames ?? output.EnableDnsSupport
  return value?.Value ?? false
}

/** A VPC in the UI's shape, with the DNS attributes DescribeVpcs leaves out. */
async function readVpc(instance: string, v: Jsonified<EC2.Vpc>): Promise<Vpc> {
  const vpcId = v.VpcId ?? ""
  const [dnsHostnames, dnsSupport] = await Promise.all([
    vpcAttribute(instance, vpcId, "enableDnsHostnames"),
    vpcAttribute(instance, vpcId, "enableDnsSupport"),
  ])
  return toVpc(v, { dnsHostnames, dnsSupport })
}

/** A new rule as one EC2 IpPermission. */
function toIpPermission(rule: VpcNewRule): Jsonified<EC2.IpPermission> {
  const description = rule.description ? { Description: rule.description } : {}
  const withPorts = rule.protocol === "tcp" || rule.protocol === "udp"
  return {
    IpProtocol: rule.protocol,
    // icmp's -1 means every type and code; every protocol takes no ports.
    ...(withPorts ? { FromPort: rule.fromPort, ToPort: rule.toPort } : {}),
    ...(rule.protocol === "icmp" ? { FromPort: -1, ToPort: -1 } : {}),
    ...(rule.peerIsGroup
      ? { UserIdGroupPairs: [{ GroupId: rule.peer, ...description }] }
      : { IpRanges: [{ CidrIp: rule.peer, ...description }] }),
  }
}

export const vpc = {
  /** Every VPC, sorted by name then ID. */
  listVpcs: async (instance: string): Promise<Vpc[]> => {
    const items = await describeAll(async (next) => {
      const page = await sdkCall<EC2.DescribeVpcsRequest, EC2.DescribeVpcsResult>(
        instance,
        ec2Service,
        "DescribeVpcs",
        { ...next },
      )
      return { items: page.Vpcs, nextToken: page.NextToken }
    })
    const vpcs = await Promise.all(items.map((v) => readVpc(instance, v)))
    return vpcs.sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id))
  },

  /** One VPC, by ID. */
  getVpc: async (instance: string, vpcId: string): Promise<Vpc> => {
    const output = await sdkCall<EC2.DescribeVpcsRequest, EC2.DescribeVpcsResult>(
      instance,
      ec2Service,
      "DescribeVpcs",
      { VpcIds: [vpcId] },
    )
    const found = output.Vpcs?.[0]
    if (!found) {
      throw new Error(`VPC ${vpcId} doesn't exist.`)
    }
    return readVpc(instance, found)
  },

  /** Creates a VPC, optionally named and with DNS hostnames on, and returns its ID. */
  createVpc: async (
    instance: string,
    input: { cidr: string; name: string; dnsHostnames: boolean },
  ): Promise<string> => {
    const output = await sdkCall<EC2.CreateVpcRequest, EC2.CreateVpcResult>(
      instance,
      ec2Service,
      "CreateVpc",
      { CidrBlock: input.cidr, ...nameTagSpecifications("vpc", input.name) },
    )
    const vpcId = output.Vpc?.VpcId
    if (!vpcId) {
      throw new Error(`EC2 returned no VPC for ${input.cidr}`)
    }
    if (input.dnsHostnames) {
      await vpc.setDnsHostnames(instance, vpcId, true)
    }
    return vpcId
  },

  /** Turns a VPC's DNS hostnames on or off. */
  setDnsHostnames: (instance: string, vpcId: string, enabled: boolean) =>
    sdkCall<EC2.ModifyVpcAttributeRequest, object>(instance, ec2Service, "ModifyVpcAttribute", {
      VpcId: vpcId,
      EnableDnsHostnames: { Value: enabled },
    }),

  /** Sets any EC2 resource's Name tag, or removes it when name is empty. */
  setName: (instance: string, resourceId: string, name: string) => {
    if (!name) {
      return sdkCall<EC2.DeleteTagsRequest, object>(instance, ec2Service, "DeleteTags", {
        Resources: [resourceId],
        Tags: [{ Key: "Name" }],
      })
    }
    return sdkCall<EC2.CreateTagsRequest, object>(instance, ec2Service, "CreateTags", {
      Resources: [resourceId],
      Tags: [{ Key: "Name", Value: name }],
    })
  },

  /**
   * Deletes a VPC. EC2 refuses while it has subnets, internet gateways,
   * route tables besides the main one, or security groups besides the
   * default one; with cleanup, those are deleted first, reporting each step.
   */
  deleteVpc: async (
    instance: string,
    vpcId: string,
    cleanup: boolean,
    onStep: (step: VpcDeleteStep) => void,
  ): Promise<void> => {
    if (cleanup) {
      // Deleting a subnet also ends its route table associations.
      onStep("subnets")
      for (const subnet of await vpc.listSubnets(instance, vpcId)) {
        await vpc.deleteSubnet(instance, subnet.id)
      }
      onStep("routeTables")
      for (const table of await vpc.listRouteTables(instance, vpcId)) {
        if (table.main) continue
        await vpc.deleteRouteTable(instance, table.id)
      }
      onStep("internetGateways")
      for (const gateway of await vpc.listInternetGateways(instance, vpcId)) {
        await vpc.deleteInternetGateway(instance, gateway.id, vpcId)
      }
      onStep("securityGroups")
      await deleteSecurityGroupsOf(instance, vpcId)
    }
    onStep("vpc")
    await sdkCall<EC2.DeleteVpcRequest, object>(instance, ec2Service, "DeleteVpc", {
      VpcId: vpcId,
    })
  },

  /** A VPC's subnets, sorted by CIDR block. */
  listSubnets: async (instance: string, vpcId: string): Promise<VpcSubnet[]> => {
    const items = await describeAll(async (next) => {
      const page = await sdkCall<EC2.DescribeSubnetsRequest, EC2.DescribeSubnetsResult>(
        instance,
        ec2Service,
        "DescribeSubnets",
        { Filters: [ec2Filter("vpc-id", vpcId)], ...next },
      )
      return { items: page.Subnets, nextToken: page.NextToken }
    })
    return items.map(toVpcSubnet).sort((a, b) => a.cidr.localeCompare(b.cidr))
  },

  /** Creates a subnet in a VPC and returns its ID. An empty zone lets EC2 pick one. */
  createSubnet: async (
    instance: string,
    input: { vpcId: string; cidr: string; availabilityZone: string; name: string },
  ): Promise<string> => {
    const output = await sdkCall<EC2.CreateSubnetRequest, EC2.CreateSubnetResult>(
      instance,
      ec2Service,
      "CreateSubnet",
      {
        VpcId: input.vpcId,
        CidrBlock: input.cidr,
        ...(input.availabilityZone ? { AvailabilityZone: input.availabilityZone } : {}),
        ...nameTagSpecifications("subnet", input.name),
      },
    )
    const subnetId = output.Subnet?.SubnetId
    if (!subnetId) {
      throw new Error(`EC2 returned no subnet for ${input.cidr}`)
    }
    return subnetId
  },

  /** Deletes a subnet. */
  deleteSubnet: (instance: string, subnetId: string) =>
    sdkCall<EC2.DeleteSubnetRequest, object>(instance, ec2Service, "DeleteSubnet", {
      SubnetId: subnetId,
    }),

  /** The names of the availability zones a subnet can be in. */
  listAvailabilityZones: async (instance: string): Promise<string[]> => {
    const output = await sdkCall<
      EC2.DescribeAvailabilityZonesRequest,
      EC2.DescribeAvailabilityZonesResult
    >(instance, ec2Service, "DescribeAvailabilityZones", {})
    return (output.AvailabilityZones ?? []).map((z) => z.ZoneName ?? "").sort()
  },

  /** A VPC's route tables, the main one first. */
  listRouteTables: async (instance: string, vpcId: string): Promise<VpcRouteTable[]> => {
    const items = await describeAll(async (next) => {
      const page = await sdkCall<EC2.DescribeRouteTablesRequest, EC2.DescribeRouteTablesResult>(
        instance,
        ec2Service,
        "DescribeRouteTables",
        { Filters: [ec2Filter("vpc-id", vpcId)], ...next },
      )
      return { items: page.RouteTables, nextToken: page.NextToken }
    })
    const tables = items.map(toVpcRouteTable)
    return tables.sort((a, b) => Number(b.main) - Number(a.main) || a.id.localeCompare(b.id))
  },

  /** Creates a route table in a VPC and returns its ID. */
  createRouteTable: async (instance: string, vpcId: string, name: string): Promise<string> => {
    const output = await sdkCall<EC2.CreateRouteTableRequest, EC2.CreateRouteTableResult>(
      instance,
      ec2Service,
      "CreateRouteTable",
      { VpcId: vpcId, ...nameTagSpecifications("route-table", name) },
    )
    const routeTableId = output.RouteTable?.RouteTableId
    if (!routeTableId) {
      throw new Error(`EC2 returned no route table for ${vpcId}`)
    }
    return routeTableId
  },

  /** Deletes a route table; EC2 refuses the main one and one still associated with a subnet. */
  deleteRouteTable: (instance: string, routeTableId: string) =>
    sdkCall<EC2.DeleteRouteTableRequest, object>(instance, ec2Service, "DeleteRouteTable", {
      RouteTableId: routeTableId,
    }),

  /** Adds a route sending an IPv4 destination to an internet gateway. */
  createRoute: (
    instance: string,
    input: { routeTableId: string; destination: string; gatewayId: string },
  ) =>
    sdkCall<EC2.CreateRouteRequest, EC2.CreateRouteResult>(instance, ec2Service, "CreateRoute", {
      RouteTableId: input.routeTableId,
      DestinationCidrBlock: input.destination,
      GatewayId: input.gatewayId,
    }),

  /** Deletes the route for an IPv4 destination. */
  deleteRoute: (instance: string, routeTableId: string, destination: string) =>
    sdkCall<EC2.DeleteRouteRequest, object>(instance, ec2Service, "DeleteRoute", {
      RouteTableId: routeTableId,
      DestinationCidrBlock: destination,
    }),

  /** Associates a subnet with a route table, replacing the main table for that subnet. */
  associateRouteTable: (instance: string, routeTableId: string, subnetId: string) =>
    sdkCall<EC2.AssociateRouteTableRequest, EC2.AssociateRouteTableResult>(
      instance,
      ec2Service,
      "AssociateRouteTable",
      { RouteTableId: routeTableId, SubnetId: subnetId },
    ),

  /** Ends a subnet's association; the subnet goes back to the main route table. */
  disassociateRouteTable: (instance: string, associationId: string) =>
    sdkCall<EC2.DisassociateRouteTableRequest, object>(
      instance,
      ec2Service,
      "DisassociateRouteTable",
      { AssociationId: associationId },
    ),

  /** The internet gateways attached to a VPC. */
  listInternetGateways: async (instance: string, vpcId: string): Promise<VpcInternetGateway[]> => {
    const items = await describeAll(async (next) => {
      const page = await sdkCall<
        EC2.DescribeInternetGatewaysRequest,
        EC2.DescribeInternetGatewaysResult
      >(instance, ec2Service, "DescribeInternetGateways", {
        Filters: [ec2Filter("attachment.vpc-id", vpcId)],
        ...next,
      })
      return { items: page.InternetGateways, nextToken: page.NextToken }
    })
    return items.map(toVpcInternetGateway)
  },

  /** Creates an internet gateway and attaches it to a VPC; returns its ID. */
  createInternetGateway: async (instance: string, vpcId: string, name: string) => {
    const output = await sdkCall<EC2.CreateInternetGatewayRequest, EC2.CreateInternetGatewayResult>(
      instance,
      ec2Service,
      "CreateInternetGateway",
      nameTagSpecifications("internet-gateway", name),
    )
    const gatewayId = output.InternetGateway?.InternetGatewayId
    if (!gatewayId) {
      throw new Error(`EC2 returned no internet gateway for ${vpcId}`)
    }
    try {
      await sdkCall<EC2.AttachInternetGatewayRequest, object>(
        instance,
        ec2Service,
        "AttachInternetGateway",
        { InternetGatewayId: gatewayId, VpcId: vpcId },
      )
    } catch (err) {
      // A gateway that couldn't be attached would only be left behind, so it goes too.
      await sdkCall<EC2.DeleteInternetGatewayRequest, object>(
        instance,
        ec2Service,
        "DeleteInternetGateway",
        { InternetGatewayId: gatewayId },
      )
      throw err
    }
    return gatewayId
  },

  /** Detaches an internet gateway from a VPC, then deletes it. */
  deleteInternetGateway: async (instance: string, gatewayId: string, vpcId: string) => {
    await sdkCall<EC2.DetachInternetGatewayRequest, object>(
      instance,
      ec2Service,
      "DetachInternetGateway",
      { InternetGatewayId: gatewayId, VpcId: vpcId },
    )
    await sdkCall<EC2.DeleteInternetGatewayRequest, object>(
      instance,
      ec2Service,
      "DeleteInternetGateway",
      { InternetGatewayId: gatewayId },
    )
  },

  /** Every security group, or with vpcId only that VPC's; sorted by name. */
  listSecurityGroups: async (instance: string, vpcId?: string): Promise<VpcSecurityGroup[]> => {
    const filters = vpcId ? { Filters: [ec2Filter("vpc-id", vpcId)] } : {}
    const items = await describeAll(async (next) => {
      const page = await sdkCall<
        EC2.DescribeSecurityGroupsRequest,
        EC2.DescribeSecurityGroupsResult
      >(instance, ec2Service, "DescribeSecurityGroups", { ...filters, ...next })
      return { items: page.SecurityGroups, nextToken: page.NextToken }
    })
    const groups = items.map(toVpcSecurityGroup)
    return groups.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  },

  /** One security group, by ID. */
  getSecurityGroup: async (instance: string, groupId: string): Promise<VpcSecurityGroup> => {
    const output = await sdkCall<
      EC2.DescribeSecurityGroupsRequest,
      EC2.DescribeSecurityGroupsResult
    >(instance, ec2Service, "DescribeSecurityGroups", { GroupIds: [groupId] })
    const found = output.SecurityGroups?.[0]
    if (!found) {
      throw new Error(`Security group ${groupId} doesn't exist.`)
    }
    return toVpcSecurityGroup(found)
  },

  /** Creates a security group in a VPC and returns its ID. */
  createSecurityGroup: async (
    instance: string,
    input: { name: string; description: string; vpcId: string },
  ): Promise<string> => {
    const output = await sdkCall<EC2.CreateSecurityGroupRequest, EC2.CreateSecurityGroupResult>(
      instance,
      ec2Service,
      "CreateSecurityGroup",
      { GroupName: input.name, Description: input.description, VpcId: input.vpcId },
    )
    if (!output.GroupId) {
      throw new Error(`EC2 returned no ID for the new security group ${input.name}`)
    }
    return output.GroupId
  },

  /** Deletes a security group; EC2 refuses the default one and one another group's rule names. */
  deleteSecurityGroup: (instance: string, groupId: string) =>
    sdkCall<EC2.DeleteSecurityGroupRequest, EC2.DeleteSecurityGroupResult>(
      instance,
      ec2Service,
      "DeleteSecurityGroup",
      { GroupId: groupId },
    ),

  /** A security group's rules, inbound and outbound. */
  listSecurityGroupRules: async (
    instance: string,
    groupId: string,
  ): Promise<VpcSecurityGroupRule[]> => {
    const items = await describeAll(async (next) => {
      const page = await sdkCall<
        EC2.DescribeSecurityGroupRulesRequest,
        EC2.DescribeSecurityGroupRulesResult
      >(instance, ec2Service, "DescribeSecurityGroupRules", {
        Filters: [ec2Filter("group-id", groupId)],
        ...next,
      })
      return { items: page.SecurityGroupRules, nextToken: page.NextToken }
    })
    return items.map(toVpcSecurityGroupRule)
  },

  /** Adds an inbound or outbound rule to a security group. */
  authorizeRule: (instance: string, groupId: string, rule: VpcNewRule) => {
    const operation = rule.egress ? "AuthorizeSecurityGroupEgress" : "AuthorizeSecurityGroupIngress"
    return sdkCall<
      EC2.AuthorizeSecurityGroupEgressRequest | EC2.AuthorizeSecurityGroupIngressRequest,
      EC2.AuthorizeSecurityGroupEgressResult | EC2.AuthorizeSecurityGroupIngressResult
    >(instance, ec2Service, operation, {
      GroupId: groupId,
      IpPermissions: [toIpPermission(rule)],
    })
  },

  /** Removes one rule from a security group, by its rule ID. */
  revokeRule: (instance: string, groupId: string, rule: { id: string; egress: boolean }) => {
    const operation = rule.egress ? "RevokeSecurityGroupEgress" : "RevokeSecurityGroupIngress"
    return sdkCall<
      EC2.RevokeSecurityGroupEgressRequest | EC2.RevokeSecurityGroupIngressRequest,
      EC2.RevokeSecurityGroupEgressResult | EC2.RevokeSecurityGroupIngressResult
    >(instance, ec2Service, operation, {
      GroupId: groupId,
      SecurityGroupRuleIds: [rule.id],
    })
  },
}

/**
 * Deletes a VPC's security groups other than the default one. EC2 won't
 * delete a group another group's rule names, so those rules go first.
 */
async function deleteSecurityGroupsOf(instance: string, vpcId: string) {
  const groups = await vpc.listSecurityGroups(instance, vpcId)
  const removable = groups.filter((g) => !g.isDefault)
  const removableIds = new Set(removable.map((g) => g.id))
  for (const group of groups) {
    const rules = await vpc.listSecurityGroupRules(instance, group.id)
    for (const rule of rules) {
      if (removableIds.has(rule.peer)) {
        await vpc.revokeRule(instance, group.id, rule)
      }
    }
  }
  for (const group of removable) {
    await vpc.deleteSecurityGroup(instance, group.id)
  }
}
