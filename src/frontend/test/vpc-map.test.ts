// EC2's VPC networking outputs in the shapes the VPC console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { EC2, Jsonified } from "../src/api/sdk.ts"
import {
  countRules,
  nameTag,
  routeNextHop,
  stackTag,
  toVpc,
  toVpcInternetGateway,
  toVpcRoute,
  toVpcRouteTable,
  toVpcSecurityGroup,
  toVpcSecurityGroupRule,
  toVpcSubnet,
} from "../src/api/vpc/map.ts"

test("a resource's name is its Name tag, or empty without one", () => {
  assert.equal(
    nameTag([
      { Key: "env", Value: "dev" },
      { Key: "Name", Value: "main" },
    ]),
    "main",
  )
  assert.equal(nameTag([{ Key: "env", Value: "dev" }]), "")
  assert.equal(nameTag(undefined), "")
})

test("a VPC lists its primary CIDR block, then the other associated ones", () => {
  const vpc: Jsonified<EC2.Vpc> = {
    VpcId: "vpc-0a1b2c3d4e5f60718",
    CidrBlock: "10.0.0.0/16",
    State: "available",
    IsDefault: false,
    Tags: [{ Key: "Name", Value: "main" }],
    CidrBlockAssociationSet: [
      {
        AssociationId: "vpc-cidr-assoc-1",
        CidrBlock: "10.0.0.0/16",
        CidrBlockState: { State: "associated" },
      },
      {
        AssociationId: "vpc-cidr-assoc-2",
        CidrBlock: "10.1.0.0/16",
        CidrBlockState: { State: "associated" },
      },
      {
        AssociationId: "vpc-cidr-assoc-3",
        CidrBlock: "10.2.0.0/16",
        CidrBlockState: { State: "disassociated" },
      },
    ],
  }
  assert.deepEqual(toVpc(vpc, { dnsHostnames: true, dnsSupport: true }), {
    id: "vpc-0a1b2c3d4e5f60718",
    name: "main",
    cidr: "10.0.0.0/16",
    cidrs: ["10.0.0.0/16", "10.1.0.0/16"],
    isDefault: false,
    state: "available",
    dnsHostnames: true,
    dnsSupport: true,
  })
})

test("a VPC missing its members is empty", () => {
  assert.deepEqual(toVpc({}, { dnsHostnames: false, dnsSupport: true }), {
    id: "",
    name: "",
    cidr: "",
    cidrs: [""],
    isDefault: false,
    state: "",
    dnsHostnames: false,
    dnsSupport: true,
  })
})

test("a subnet counts its free addresses", () => {
  const subnet: Jsonified<EC2.Subnet> = {
    SubnetId: "subnet-0123456789abcdef0",
    VpcId: "vpc-0a1b2c3d4e5f60718",
    CidrBlock: "10.0.1.0/24",
    AvailabilityZone: "us-east-1a",
    AvailableIpAddressCount: 251,
    MapPublicIpOnLaunch: true,
    Tags: [{ Key: "Name", Value: "public-a" }],
  }
  assert.deepEqual(toVpcSubnet(subnet), {
    id: "subnet-0123456789abcdef0",
    name: "public-a",
    cidr: "10.0.1.0/24",
    availabilityZone: "us-east-1a",
    availableIps: 251,
    mapPublicIp: true,
  })
  assert.deepEqual(toVpcSubnet({}), {
    id: "",
    name: "",
    cidr: "",
    availabilityZone: "",
    availableIps: 0,
    mapPublicIp: false,
  })
})

test("a route's next hop is the first next-hop member set, or a dash", () => {
  assert.equal(routeNextHop({ GatewayId: "local" }), "local")
  assert.equal(routeNextHop({ NatGatewayId: "nat-0123456789abcdef0" }), "nat-0123456789abcdef0")
  assert.equal(routeNextHop({}), "—")
})

test("only a route someone created can be deleted", () => {
  const local: Jsonified<EC2.Route> = {
    DestinationCidrBlock: "10.0.0.0/16",
    GatewayId: "local",
    Origin: "CreateRouteTable",
    State: "active",
  }
  const created: Jsonified<EC2.Route> = {
    DestinationCidrBlock: "0.0.0.0/0",
    GatewayId: "igw-0123456789abcdef0",
    Origin: "CreateRoute",
    State: "active",
  }
  assert.deepEqual(toVpcRoute(local), {
    destination: "10.0.0.0/16",
    nextHop: "local",
    state: "active",
    origin: "CreateRouteTable",
    deletable: false,
  })
  assert.deepEqual(toVpcRoute(created), {
    destination: "0.0.0.0/0",
    nextHop: "igw-0123456789abcdef0",
    state: "active",
    origin: "CreateRoute",
    deletable: true,
  })
})

test("a route to a prefix list shows it, but can't be deleted by CIDR block", () => {
  const route = toVpcRoute({
    DestinationPrefixListId: "pl-63a5400a",
    GatewayId: "vpce-0123456789abcdef0",
    Origin: "CreateRoute",
  })
  assert.equal(route.destination, "pl-63a5400a")
  assert.equal(route.deletable, false)
})

test("a route table is the main one when one of its associations says so", () => {
  const table: Jsonified<EC2.RouteTable> = {
    RouteTableId: "rtb-0123456789abcdef0",
    VpcId: "vpc-0a1b2c3d4e5f60718",
    Associations: [
      { RouteTableAssociationId: "rtbassoc-1", Main: true },
      { RouteTableAssociationId: "rtbassoc-2", Main: false, SubnetId: "subnet-1" },
    ],
    Routes: [{ DestinationCidrBlock: "10.0.0.0/16", GatewayId: "local" }],
  }
  const mapped = toVpcRouteTable(table)
  assert.equal(mapped.id, "rtb-0123456789abcdef0")
  assert.equal(mapped.name, "")
  assert.equal(mapped.main, true)
  assert.deepEqual(mapped.associations, [
    { id: "rtbassoc-1", subnetId: undefined, main: true },
    { id: "rtbassoc-2", subnetId: "subnet-1", main: false },
  ])
  assert.equal(mapped.routes.length, 1)
  assert.deepEqual(toVpcRouteTable({}), {
    id: "",
    name: "",
    main: false,
    associations: [],
    routes: [],
  })
})

test("an internet gateway lists the VPCs it's attached to", () => {
  const gateway: Jsonified<EC2.InternetGateway> = {
    InternetGatewayId: "igw-0123456789abcdef0",
    Attachments: [{ VpcId: "vpc-0a1b2c3d4e5f60718", State: "attached" }],
    Tags: [{ Key: "Name", Value: "main-igw" }],
  }
  assert.deepEqual(toVpcInternetGateway(gateway), {
    id: "igw-0123456789abcdef0",
    name: "main-igw",
    attachedVpcs: ["vpc-0a1b2c3d4e5f60718"],
  })
  assert.deepEqual(toVpcInternetGateway({}), { id: "", name: "", attachedVpcs: [] })
})

test("each CIDR block, group and prefix list of a permission is one rule", () => {
  const permissions: Jsonified<EC2.IpPermission>[] = [
    {
      IpProtocol: "tcp",
      FromPort: 443,
      ToPort: 443,
      IpRanges: [{ CidrIp: "0.0.0.0/0" }, { CidrIp: "10.0.0.0/8" }],
      Ipv6Ranges: [{ CidrIpv6: "::/0" }],
    },
    {
      IpProtocol: "-1",
      UserIdGroupPairs: [{ GroupId: "sg-0123456789abcdef0" }],
      PrefixListIds: [{ PrefixListId: "pl-63a5400a" }],
    },
  ]
  assert.equal(countRules(permissions), 5)
  assert.equal(countRules(undefined), 0)
})

test("a security group named default is the VPC's default one", () => {
  const group: Jsonified<EC2.SecurityGroup> = {
    GroupId: "sg-0123456789abcdef0",
    GroupName: "default",
    Description: "default VPC security group",
    VpcId: "vpc-0a1b2c3d4e5f60718",
    IpPermissions: [{ IpProtocol: "-1", UserIdGroupPairs: [{ GroupId: "sg-0123456789abcdef0" }] }],
    IpPermissionsEgress: [{ IpProtocol: "-1", IpRanges: [{ CidrIp: "0.0.0.0/0" }] }],
  }
  assert.deepEqual(toVpcSecurityGroup(group), {
    id: "sg-0123456789abcdef0",
    name: "default",
    description: "default VPC security group",
    vpcId: "vpc-0a1b2c3d4e5f60718",
    isDefault: true,
    inboundRules: 1,
    outboundRules: 1,
  })
  assert.equal(toVpcSecurityGroup({}).isDefault, false)
})

test("a rule's peer is its CIDR block, prefix list or group", () => {
  const rule: Jsonified<EC2.SecurityGroupRule> = {
    SecurityGroupRuleId: "sgr-0123456789abcdef0",
    GroupId: "sg-0123456789abcdef0",
    IsEgress: false,
    IpProtocol: "tcp",
    FromPort: 22,
    ToPort: 22,
    CidrIpv4: "203.0.113.0/24",
    Description: "SSH from the office",
  }
  assert.deepEqual(toVpcSecurityGroupRule(rule), {
    id: "sgr-0123456789abcdef0",
    egress: false,
    protocol: "tcp",
    fromPort: 22,
    toPort: 22,
    peer: "203.0.113.0/24",
    description: "SSH from the office",
  })
  const fromGroup = toVpcSecurityGroupRule({
    ReferencedGroupInfo: { GroupId: "sg-0fedcba9876543210" },
  })
  assert.equal(fromGroup.peer, "sg-0fedcba9876543210")
})

test("a rule missing its members takes every port and has no peer", () => {
  assert.deepEqual(toVpcSecurityGroupRule({}), {
    id: "",
    egress: false,
    protocol: "",
    fromPort: -1,
    toPort: -1,
    peer: "—",
    description: "",
  })
})

test("the stack a VPC or subnet came from, from CloudFormation's tag", () => {
  const tags = [
    { Key: "Name", Value: "AppStack/Vpc/PublicSubnet1" },
    { Key: "aws:cloudformation:stack-name", Value: "AppStack" },
  ]
  assert.equal(stackTag(tags), "AppStack")
  assert.equal(stackTag([{ Key: "Name", Value: "plain" }]), undefined)
  assert.equal(toVpcSubnet({ SubnetId: "subnet-1", Tags: tags }).stack, "AppStack")
  assert.equal("stack" in toVpcSubnet({ SubnetId: "subnet-2" }), false)
})
