// EKS: outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { EKS, Jsonified } from "../sdk"

export type Cluster = {
  name: string
  arn: string
  /** CREATING, ACTIVE, UPDATING, DELETING or FAILED. */
  status: string
  version: string
  platformVersion?: string
  /** On this release, https://127.0.0.1:<port>: a small Kubernetes API. */
  endpoint?: string
  oidcIssuer?: string
  authenticationMode?: string
  roleArn?: string
  subnets: string[]
  securityGroup?: string
  serviceCidr?: string
  publicAccess: boolean
  created?: string
  region: string
  /** Its tags. */
  tags: Record<string, string>
}

export function cluster(c: Jsonified<EKS.Cluster>): Cluster {
  const arn = c.arn ?? ""
  return {
    name: c.name ?? "",
    arn,
    status: c.status ?? "",
    version: c.version ?? "",
    ...(c.platformVersion && { platformVersion: c.platformVersion }),
    ...(c.endpoint && { endpoint: c.endpoint }),
    ...(c.identity?.oidc?.issuer && { oidcIssuer: c.identity.oidc.issuer }),
    ...(c.accessConfig?.authenticationMode && {
      authenticationMode: c.accessConfig.authenticationMode,
    }),
    ...(c.roleArn && { roleArn: c.roleArn }),
    subnets: c.resourcesVpcConfig?.subnetIds ?? [],
    ...(c.resourcesVpcConfig?.clusterSecurityGroupId && {
      securityGroup: c.resourcesVpcConfig.clusterSecurityGroupId,
    }),
    ...(c.kubernetesNetworkConfig?.serviceIpv4Cidr && {
      serviceCidr: c.kubernetesNetworkConfig.serviceIpv4Cidr,
    }),
    publicAccess: c.resourcesVpcConfig?.endpointPublicAccess ?? false,
    ...(c.createdAt !== undefined && { created: c.createdAt }),
    region: arn.split(":")[3] ?? "",
    tags: c.tags ?? {},
  }
}

/** Whether a cluster or one of its parts is on its way somewhere, so its page polls. */
export function changing(status: string): boolean {
  return status === "CREATING" || status === "UPDATING" || status === "DELETING"
}

export type Nodegroup = {
  name: string
  status: string
  version?: string
  releaseVersion?: string
  min: number
  desired: number
  max: number
  instanceTypes: string[]
  amiType?: string
  capacityType?: string
  labels: Record<string, string>
  issues: { code: string; message: string }[]
}

export function nodegroup(n: Jsonified<EKS.Nodegroup>): Nodegroup {
  return {
    name: n.nodegroupName ?? "",
    status: n.status ?? "",
    ...(n.version && { version: n.version }),
    ...(n.releaseVersion && { releaseVersion: n.releaseVersion }),
    min: n.scalingConfig?.minSize ?? 0,
    desired: n.scalingConfig?.desiredSize ?? 0,
    max: n.scalingConfig?.maxSize ?? 0,
    instanceTypes: n.instanceTypes ?? [],
    ...(n.amiType && { amiType: n.amiType }),
    ...(n.capacityType && { capacityType: n.capacityType }),
    labels: n.labels ?? {},
    issues: (n.health?.issues ?? []).map((i) => ({ code: i.code ?? "", message: i.message ?? "" })),
  }
}

export type Update = {
  id: string
  /** VersionUpdate, ConfigUpdate, … */
  type: string
  /** InProgress, Failed, Cancelled or Successful. */
  status: string
  params: { type: string; value: string }[]
  errors: string[]
  created?: string
  /** The node group it's for, if any. */
  nodegroup?: string
}

export function update(u: Jsonified<EKS.Update>, nodegroupName?: string): Update {
  return {
    id: u.id ?? "",
    type: u.type ?? "",
    status: u.status ?? "",
    params: (u.params ?? []).map((p) => ({ type: p.type ?? "", value: p.value ?? "" })),
    errors: (u.errors ?? []).map((e) => e.errorMessage ?? e.errorCode ?? ""),
    ...(u.createdAt !== undefined && { created: u.createdAt }),
    ...(nodegroupName && { nodegroup: nodegroupName }),
  }
}

export type Addon = { name: string; version: string; status: string; issues: string[] }

export function addon(a: Jsonified<EKS.Addon>): Addon {
  return {
    name: a.addonName ?? "",
    version: a.addonVersion ?? "",
    status: a.status ?? "",
    issues: (a.health?.issues ?? []).map((i) => i.message ?? i.code ?? ""),
  }
}

/** An add-on's versions that run on a Kubernetes version, newest first, the default marked. */
export type AddonVersions = { name: string; versions: { version: string; isDefault: boolean }[] }

export function addonVersions(
  info: Jsonified<EKS.AddonInfo>,
  kubernetesVersion: string,
): AddonVersions {
  return {
    name: info.addonName ?? "",
    versions: (info.addonVersions ?? [])
      .filter((v) => (v.compatibilities ?? []).some((c) => c.clusterVersion === kubernetesVersion))
      .map((v) => ({
        version: v.addonVersion ?? "",
        isDefault: (v.compatibilities ?? []).some(
          (c) => c.clusterVersion === kubernetesVersion && c.defaultVersion,
        ),
      })),
  }
}

export type Insight = { name: string; category?: string; status: string; reason?: string }

export function insight(i: Jsonified<EKS.InsightSummary>): Insight {
  return {
    name: i.name ?? "",
    ...(i.category && { category: i.category }),
    status: i.insightStatus?.status ?? "UNKNOWN",
    ...(i.insightStatus?.reason && { reason: i.insightStatus.reason }),
  }
}
