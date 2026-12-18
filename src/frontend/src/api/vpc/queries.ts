// VPC: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type VpcDeleteStep, type VpcNewRule, vpc } from "./client"

const vpcKeys = {
  all: (instance: string) => ["vpc", instance] as const,
  vpcs: (instance: string) => ["vpc", instance, "vpcs"] as const,
  vpc: (instance: string, vpcId: string) => ["vpc", instance, "vpc", vpcId] as const,
  subnets: (instance: string, vpcId: string) => ["vpc", instance, "vpc", vpcId, "subnets"] as const,
  routeTables: (instance: string, vpcId: string) =>
    ["vpc", instance, "vpc", vpcId, "routeTables"] as const,
  internetGateways: (instance: string, vpcId: string) =>
    ["vpc", instance, "vpc", vpcId, "internetGateways"] as const,
  zones: (instance: string) => ["vpc", instance, "zones"] as const,
  securityGroups: (instance: string, vpcId: string | undefined) =>
    ["vpc", instance, "securityGroups", vpcId ?? "all"] as const,
  securityGroup: (instance: string, groupId: string) =>
    ["vpc", instance, "securityGroup", groupId] as const,
  rules: (instance: string, groupId: string) =>
    ["vpc", instance, "securityGroup", groupId, "rules"] as const,
}

/**
 * A VPC change. Subnets, routes, gateways and groups show up in several
 * views (counts, pickers), so every change refetches all of VPC.
 */
function useVpcMutation<I, O>(instance: string, mutationFn: (input: I) => Promise<O>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: vpcKeys.all(instance) }),
  })
}

/** Every VPC on an instance, with its DNS settings. */
export function useVpcs(instance: string) {
  return useQuery({
    queryKey: vpcKeys.vpcs(instance),
    queryFn: () => vpc.listVpcs(instance),
  })
}

/** One VPC, by ID. */
export function useVpc(instance: string, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.vpc(instance, vpcId),
    queryFn: () => vpc.getVpc(instance, vpcId),
  })
}

/** A VPC's subnets. */
export function useVpcSubnets(instance: string, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.subnets(instance, vpcId),
    queryFn: () => vpc.listSubnets(instance, vpcId),
  })
}

/** A VPC's route tables, the main one first. */
export function useVpcRouteTables(instance: string, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.routeTables(instance, vpcId),
    queryFn: () => vpc.listRouteTables(instance, vpcId),
  })
}

/** The internet gateways attached to a VPC. */
export function useVpcInternetGateways(instance: string, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.internetGateways(instance, vpcId),
    queryFn: () => vpc.listInternetGateways(instance, vpcId),
  })
}

/** The availability zones a subnet can be in. */
export function useAvailabilityZones(instance: string) {
  return useQuery({
    queryKey: vpcKeys.zones(instance),
    queryFn: () => vpc.listAvailabilityZones(instance),
  })
}

/** Every security group, or with vpcId only that VPC's. */
export function useSecurityGroups(instance: string, vpcId?: string) {
  return useQuery({
    queryKey: vpcKeys.securityGroups(instance, vpcId),
    queryFn: () => vpc.listSecurityGroups(instance, vpcId),
  })
}

/** One security group, by ID. */
export function useSecurityGroup(instance: string, groupId: string) {
  return useQuery({
    queryKey: vpcKeys.securityGroup(instance, groupId),
    queryFn: () => vpc.getSecurityGroup(instance, groupId),
  })
}

/** A security group's inbound and outbound rules. */
export function useSecurityGroupRules(instance: string, groupId: string) {
  return useQuery({
    queryKey: vpcKeys.rules(instance, groupId),
    queryFn: () => vpc.listSecurityGroupRules(instance, groupId),
  })
}

/** Creates a VPC; resolves to its ID. */
export function useCreateVpc(instance: string) {
  return useVpcMutation(instance, (input: { cidr: string; name: string; dnsHostnames: boolean }) =>
    vpc.createVpc(instance, input),
  )
}

/** Turns a VPC's DNS hostnames on or off. */
export function useSetVpcDnsHostnames(instance: string, vpcId: string) {
  return useVpcMutation(instance, (enabled: boolean) =>
    vpc.setDnsHostnames(instance, vpcId, enabled),
  )
}

/** Sets or removes an EC2 resource's Name tag. */
export function useSetEc2Name(instance: string) {
  return useVpcMutation(instance, ({ resourceId, name }: { resourceId: string; name: string }) =>
    vpc.setName(instance, resourceId, name),
  )
}

/** Deletes a VPC, and with cleanup its contents first, reporting each step. */
export function useDeleteVpc(instance: string) {
  return useVpcMutation(
    instance,
    (input: { vpcId: string; cleanup: boolean; onStep: (step: VpcDeleteStep) => void }) =>
      vpc.deleteVpc(instance, input.vpcId, input.cleanup, input.onStep),
  )
}

/** Creates a subnet; resolves to its ID. */
export function useCreateSubnet(instance: string) {
  return useVpcMutation(
    instance,
    (input: { vpcId: string; cidr: string; availabilityZone: string; name: string }) =>
      vpc.createSubnet(instance, input),
  )
}

/** Deletes a subnet. */
export function useDeleteSubnet(instance: string) {
  return useVpcMutation(instance, (subnetId: string) => vpc.deleteSubnet(instance, subnetId))
}

/** Creates a route table in a VPC; resolves to its ID. */
export function useCreateRouteTable(instance: string, vpcId: string) {
  return useVpcMutation(instance, (name: string) => vpc.createRouteTable(instance, vpcId, name))
}

/** Deletes a route table. */
export function useDeleteRouteTable(instance: string) {
  return useVpcMutation(instance, (routeTableId: string) =>
    vpc.deleteRouteTable(instance, routeTableId),
  )
}

/** Adds a route to an internet gateway. */
export function useCreateRoute(instance: string) {
  return useVpcMutation(
    instance,
    (input: { routeTableId: string; destination: string; gatewayId: string }) =>
      vpc.createRoute(instance, input),
  )
}

/** Deletes a route by its IPv4 destination. */
export function useDeleteRoute(instance: string) {
  return useVpcMutation(
    instance,
    ({ routeTableId, destination }: { routeTableId: string; destination: string }) =>
      vpc.deleteRoute(instance, routeTableId, destination),
  )
}

/** Associates a subnet with a route table. */
export function useAssociateRouteTable(instance: string) {
  return useVpcMutation(
    instance,
    ({ routeTableId, subnetId }: { routeTableId: string; subnetId: string }) =>
      vpc.associateRouteTable(instance, routeTableId, subnetId),
  )
}

/** Ends a subnet's route table association. */
export function useDisassociateRouteTable(instance: string) {
  return useVpcMutation(instance, (associationId: string) =>
    vpc.disassociateRouteTable(instance, associationId),
  )
}

/** Creates an internet gateway and attaches it to a VPC; resolves to its ID. */
export function useCreateInternetGateway(instance: string, vpcId: string) {
  return useVpcMutation(instance, (name: string) =>
    vpc.createInternetGateway(instance, vpcId, name),
  )
}

/** Detaches an internet gateway from a VPC and deletes it. */
export function useDeleteInternetGateway(instance: string, vpcId: string) {
  return useVpcMutation(instance, (gatewayId: string) =>
    vpc.deleteInternetGateway(instance, gatewayId, vpcId),
  )
}

/** Creates a security group; resolves to its ID. */
export function useCreateSecurityGroup(instance: string) {
  return useVpcMutation(instance, (input: { name: string; description: string; vpcId: string }) =>
    vpc.createSecurityGroup(instance, input),
  )
}

/** Deletes a security group. */
export function useDeleteSecurityGroup(instance: string) {
  return useVpcMutation(instance, (groupId: string) => vpc.deleteSecurityGroup(instance, groupId))
}

/** Adds an inbound or outbound rule to a security group. */
export function useAuthorizeSecurityGroupRule(instance: string, groupId: string) {
  return useVpcMutation(instance, (rule: VpcNewRule) => vpc.authorizeRule(instance, groupId, rule))
}

/** Removes one rule from a security group. */
export function useRevokeSecurityGroupRule(instance: string, groupId: string) {
  return useVpcMutation(instance, (rule: { id: string; egress: boolean }) =>
    vpc.revokeRule(instance, groupId, rule),
  )
}
