// VPC: TanStack Query hooks for its console, and their query keys.

import { useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { type VpcDeleteStep, type VpcNewRule, vpc } from "./client"

const vpcKeys = {
  all: (where: RegionParams) => ["vpc", where] as const,
  vpcs: (where: RegionParams) => ["vpc", where, "vpcs"] as const,
  vpc: (where: RegionParams, vpcId: string) => ["vpc", where, "vpc", vpcId] as const,
  subnets: (where: RegionParams, vpcId: string) => ["vpc", where, "vpc", vpcId, "subnets"] as const,
  routeTables: (where: RegionParams, vpcId: string) =>
    ["vpc", where, "vpc", vpcId, "routeTables"] as const,
  internetGateways: (where: RegionParams, vpcId: string) =>
    ["vpc", where, "vpc", vpcId, "internetGateways"] as const,
  zones: (where: RegionParams) => ["vpc", where, "zones"] as const,
  securityGroups: (where: RegionParams, vpcId: string | undefined) =>
    ["vpc", where, "securityGroups", vpcId ?? "all"] as const,
  securityGroup: (where: RegionParams, groupId: string) =>
    ["vpc", where, "securityGroup", groupId] as const,
  rules: (where: RegionParams, groupId: string) =>
    ["vpc", where, "securityGroup", groupId, "rules"] as const,
}

/** Every VPC on an instance, with its DNS settings. */
export function useVpcs(where: RegionParams) {
  return useQuery({
    queryKey: vpcKeys.vpcs(where),
    queryFn: () => vpc.listVpcs(where),
  })
}

/** One VPC, by ID. */
export function useVpc(where: RegionParams, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.vpc(where, vpcId),
    queryFn: () => vpc.getVpc(where, vpcId),
  })
}

/** A VPC's subnets. */
export function useVpcSubnets(where: RegionParams, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.subnets(where, vpcId),
    queryFn: () => vpc.listSubnets(where, vpcId),
  })
}

/** A VPC's route tables, the main one first. */
export function useVpcRouteTables(where: RegionParams, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.routeTables(where, vpcId),
    queryFn: () => vpc.listRouteTables(where, vpcId),
  })
}

/** The internet gateways attached to a VPC. */
export function useVpcInternetGateways(where: RegionParams, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.internetGateways(where, vpcId),
    queryFn: () => vpc.listInternetGateways(where, vpcId),
  })
}

/** The availability zones a subnet can be in. */
export function useAvailabilityZones(where: RegionParams) {
  return useQuery({
    queryKey: vpcKeys.zones(where),
    queryFn: () => vpc.listAvailabilityZones(where),
  })
}

/** Every security group, or with vpcId only that VPC's. */
export function useSecurityGroups(where: RegionParams, vpcId?: string) {
  return useQuery({
    queryKey: vpcKeys.securityGroups(where, vpcId),
    queryFn: () => vpc.listSecurityGroups(where, vpcId),
  })
}

/** One security group, by ID. */
export function useSecurityGroup(where: RegionParams, groupId: string) {
  return useQuery({
    queryKey: vpcKeys.securityGroup(where, groupId),
    queryFn: () => vpc.getSecurityGroup(where, groupId),
  })
}

/** A security group's inbound and outbound rules. */
export function useSecurityGroupRules(where: RegionParams, groupId: string) {
  return useQuery({
    queryKey: vpcKeys.rules(where, groupId),
    queryFn: () => vpc.listSecurityGroupRules(where, groupId),
  })
}

/** Creates a VPC; resolves to its ID. */
export function useCreateVpc(where: RegionParams) {
  return useChange(
    (input: { cidr: string; name: string; dnsHostnames: boolean }) => vpc.createVpc(where, input),
    vpcKeys.all(where),
  )
}

/** Turns a VPC's DNS hostnames on or off. */
export function useSetVpcDnsHostnames(where: RegionParams, vpcId: string) {
  return useChange(
    (enabled: boolean) => vpc.setDnsHostnames(where, vpcId, enabled),
    vpcKeys.all(where),
  )
}

/** Sets or removes an EC2 resource's Name tag. */
export function useSetEc2Name(where: RegionParams) {
  return useChange(
    ({ resourceId, name }: { resourceId: string; name: string }) =>
      vpc.setName(where, resourceId, name),
    vpcKeys.all(where),
  )
}

/** Deletes a VPC, and with cleanup its contents first, reporting each step. */
export function useDeleteVpc(where: RegionParams) {
  return useChange(
    (input: { vpcId: string; cleanup: boolean; onStep: (step: VpcDeleteStep) => void }) =>
      vpc.deleteVpc(where, input.vpcId, input.cleanup, input.onStep),
    vpcKeys.all(where),
  )
}

/** Creates a subnet; resolves to its ID. */
export function useCreateSubnet(where: RegionParams) {
  return useChange(
    (input: { vpcId: string; cidr: string; availabilityZone: string; name: string }) =>
      vpc.createSubnet(where, input),
    vpcKeys.all(where),
  )
}

/** Deletes a subnet. */
export function useDeleteSubnet(where: RegionParams) {
  return useChange((subnetId: string) => vpc.deleteSubnet(where, subnetId), vpcKeys.all(where))
}

/** Creates a route table in a VPC; resolves to its ID. */
export function useCreateRouteTable(where: RegionParams, vpcId: string) {
  return useChange((name: string) => vpc.createRouteTable(where, vpcId, name), vpcKeys.all(where))
}

/** Deletes a route table. */
export function useDeleteRouteTable(where: RegionParams) {
  return useChange(
    (routeTableId: string) => vpc.deleteRouteTable(where, routeTableId),
    vpcKeys.all(where),
  )
}

/** Adds a route to an internet gateway. */
export function useCreateRoute(where: RegionParams) {
  return useChange(
    (input: { routeTableId: string; destination: string; gatewayId: string }) =>
      vpc.createRoute(where, input),
    vpcKeys.all(where),
  )
}

/** Deletes a route by its IPv4 destination. */
export function useDeleteRoute(where: RegionParams) {
  return useChange(
    ({ routeTableId, destination }: { routeTableId: string; destination: string }) =>
      vpc.deleteRoute(where, routeTableId, destination),
    vpcKeys.all(where),
  )
}

/** Associates a subnet with a route table. */
export function useAssociateRouteTable(where: RegionParams) {
  return useChange(
    ({ routeTableId, subnetId }: { routeTableId: string; subnetId: string }) =>
      vpc.associateRouteTable(where, routeTableId, subnetId),
    vpcKeys.all(where),
  )
}

/** Ends a subnet's route table association. */
export function useDisassociateRouteTable(where: RegionParams) {
  return useChange(
    (associationId: string) => vpc.disassociateRouteTable(where, associationId),
    vpcKeys.all(where),
  )
}

/** Creates an internet gateway and attaches it to a VPC; resolves to its ID. */
export function useCreateInternetGateway(where: RegionParams, vpcId: string) {
  return useChange(
    (name: string) => vpc.createInternetGateway(where, vpcId, name),
    vpcKeys.all(where),
  )
}

/** Detaches an internet gateway from a VPC and deletes it. */
export function useDeleteInternetGateway(where: RegionParams, vpcId: string) {
  return useChange(
    (gatewayId: string) => vpc.deleteInternetGateway(where, gatewayId, vpcId),
    vpcKeys.all(where),
  )
}

/** Creates a security group; resolves to its ID. */
export function useCreateSecurityGroup(where: RegionParams) {
  return useChange(
    (input: { name: string; description: string; vpcId: string }) =>
      vpc.createSecurityGroup(where, input),
    vpcKeys.all(where),
  )
}

/** Deletes a security group. */
export function useDeleteSecurityGroup(where: RegionParams) {
  return useChange((groupId: string) => vpc.deleteSecurityGroup(where, groupId), vpcKeys.all(where))
}

/** Adds an inbound or outbound rule to a security group. */
export function useAuthorizeSecurityGroupRule(where: RegionParams, groupId: string) {
  return useChange(
    (rule: VpcNewRule) => vpc.authorizeRule(where, groupId, rule),
    vpcKeys.all(where),
  )
}

/** Removes one rule from a security group. */
export function useRevokeSecurityGroupRule(where: RegionParams, groupId: string) {
  return useChange(
    (rule: { id: string; egress: boolean }) => vpc.revokeRule(where, groupId, rule),
    vpcKeys.all(where),
  )
}
