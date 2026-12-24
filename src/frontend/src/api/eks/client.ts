// EKS: its calls through the engine, with the AWS SDK's own types.

import type { RegionParams } from "@/api/types"
import { sdkCall } from "../client"
import type { EKS, Jsonified } from "../sdk"
import {
  type Addon,
  type AddonVersions,
  addon,
  addonVersions,
  type Cluster,
  cluster,
  type Insight,
  insight,
  type Nodegroup,
  nodegroup,
  type Update,
  update,
} from "./map"

/** One EKS call, its input and output typed by the SDK. */
function eksCall<Input, Output>(where: RegionParams, operation: string, input: Jsonified<Input>) {
  return sdkCall<Input, Output>(where, "eks", operation, input)
}

/** Reads every page of a list that pages by nextToken. */
async function allPages<Item>(
  read: (token: string | undefined) => Promise<{ items: Item[]; next?: string }>,
): Promise<Item[]> {
  const items: Item[] = []
  let token: string | undefined
  do {
    const page = await read(token)
    items.push(...page.items)
    token = page.next
  } while (token)
  return items
}

/** An access entry with its associated access policies. */
export type AccessEntry = {
  principalArn: string
  type?: string
  username?: string
  groups: string[]
  policies: { policyArn: string; scope: string }[]
}

export const eks = {
  async clusters(where: RegionParams): Promise<Cluster[]> {
    const names = await allPages(async (token) => {
      const out = await eksCall<EKS.ListClustersRequest, EKS.ListClustersResponse>(
        where,
        "ListClusters",
        token ? { nextToken: token } : {},
      )
      return { items: out.clusters ?? [], next: out.nextToken }
    })
    const clusters = await Promise.all(names.map((name) => eks.cluster(where, name)))
    return clusters.sort((a, b) => a.name.localeCompare(b.name))
  },

  async cluster(where: RegionParams, name: string): Promise<Cluster> {
    const out = await eksCall<EKS.DescribeClusterRequest, EKS.DescribeClusterResponse>(
      where,
      "DescribeCluster",
      { name },
    )
    return cluster(out.cluster ?? {})
  },

  async deleteCluster(where: RegionParams, name: string): Promise<void> {
    await eksCall<EKS.DeleteClusterRequest, EKS.DeleteClusterResponse>(where, "DeleteCluster", {
      name,
    })
  },

  /** Starts the upgrade to a version; returns the update's ID. */
  async upgrade(where: RegionParams, name: string, version: string): Promise<string> {
    const out = await eksCall<EKS.UpdateClusterVersionRequest, EKS.UpdateClusterVersionResponse>(
      where,
      "UpdateClusterVersion",
      { name, version },
    )
    return out.update?.id ?? ""
  },

  async nodegroups(where: RegionParams, clusterName: string): Promise<Nodegroup[]> {
    const names = await allPages(async (token) => {
      const out = await eksCall<EKS.ListNodegroupsRequest, EKS.ListNodegroupsResponse>(
        where,
        "ListNodegroups",
        { clusterName, ...(token && { nextToken: token }) },
      )
      return { items: out.nodegroups ?? [], next: out.nextToken }
    })
    return Promise.all(
      names.map(async (nodegroupName) => {
        const out = await eksCall<EKS.DescribeNodegroupRequest, EKS.DescribeNodegroupResponse>(
          where,
          "DescribeNodegroup",
          { clusterName, nodegroupName },
        )
        return nodegroup(out.nodegroup ?? {})
      }),
    )
  },

  async scale(
    where: RegionParams,
    clusterName: string,
    nodegroupName: string,
    sizes: { min: number; desired: number; max: number },
  ): Promise<void> {
    await eksCall<EKS.UpdateNodegroupConfigRequest, EKS.UpdateNodegroupConfigResponse>(
      where,
      "UpdateNodegroupConfig",
      {
        clusterName,
        nodegroupName,
        scalingConfig: { minSize: sizes.min, desiredSize: sizes.desired, maxSize: sizes.max },
      },
    )
  },

  async fargateProfiles(where: RegionParams, clusterName: string): Promise<string[]> {
    return allPages(async (token) => {
      const out = await eksCall<EKS.ListFargateProfilesRequest, EKS.ListFargateProfilesResponse>(
        where,
        "ListFargateProfiles",
        { clusterName, ...(token && { nextToken: token }) },
      )
      return { items: out.fargateProfileNames ?? [], next: out.nextToken }
    })
  },

  /** The cluster's updates and each node group's, newest first. */
  async updates(where: RegionParams, name: string, nodegroups: string[]): Promise<Update[]> {
    const owners = [undefined, ...nodegroups]
    const lists = await Promise.all(
      owners.map(async (nodegroupName) => {
        const ids = await allPages(async (token) => {
          const out = await eksCall<EKS.ListUpdatesRequest, EKS.ListUpdatesResponse>(
            where,
            "ListUpdates",
            {
              name,
              ...(nodegroupName && { nodegroupName }),
              ...(token && { nextToken: token }),
            },
          )
          return { items: out.updateIds ?? [], next: out.nextToken }
        })
        return Promise.all(
          ids.map(async (updateId) => {
            const out = await eksCall<EKS.DescribeUpdateRequest, EKS.DescribeUpdateResponse>(
              where,
              "DescribeUpdate",
              { name, updateId, ...(nodegroupName && { nodegroupName }) },
            )
            return update(out.update ?? {}, nodegroupName)
          }),
        )
      }),
    )
    return lists.flat().sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))
  },

  async insights(where: RegionParams, clusterName: string): Promise<Insight[]> {
    const out = await eksCall<EKS.ListInsightsRequest, EKS.ListInsightsResponse>(
      where,
      "ListInsights",
      {
        clusterName,
      },
    )
    return (out.insights ?? []).map(insight)
  },

  async addons(where: RegionParams, clusterName: string): Promise<Addon[]> {
    const names = await allPages(async (token) => {
      const out = await eksCall<EKS.ListAddonsRequest, EKS.ListAddonsResponse>(
        where,
        "ListAddons",
        {
          clusterName,
          ...(token && { nextToken: token }),
        },
      )
      return { items: out.addons ?? [], next: out.nextToken }
    })
    return Promise.all(
      names.map(async (addonName) => {
        const out = await eksCall<EKS.DescribeAddonRequest, EKS.DescribeAddonResponse>(
          where,
          "DescribeAddon",
          { clusterName, addonName },
        )
        return addon(out.addon ?? {})
      }),
    )
  },

  /** An add-on's versions for a Kubernetes version. */
  async addonVersions(
    where: RegionParams,
    addonName: string,
    kubernetesVersion: string,
  ): Promise<AddonVersions> {
    const out = await eksCall<EKS.DescribeAddonVersionsRequest, EKS.DescribeAddonVersionsResponse>(
      where,
      "DescribeAddonVersions",
      { addonName, kubernetesVersion },
    )
    const info = out.addons?.[0]
    return info ? addonVersions(info, kubernetesVersion) : { versions: [] }
  },

  async accessEntries(where: RegionParams, clusterName: string): Promise<AccessEntry[]> {
    const arns = await allPages(async (token) => {
      const out = await eksCall<EKS.ListAccessEntriesRequest, EKS.ListAccessEntriesResponse>(
        where,
        "ListAccessEntries",
        { clusterName, ...(token && { nextToken: token }) },
      )
      return { items: out.accessEntries ?? [], next: out.nextToken }
    })
    return Promise.all(
      arns.map(async (principalArn) => {
        const [entry, policies] = await Promise.all([
          eksCall<EKS.DescribeAccessEntryRequest, EKS.DescribeAccessEntryResponse>(
            where,
            "DescribeAccessEntry",
            { clusterName, principalArn },
          ),
          eksCall<
            EKS.ListAssociatedAccessPoliciesRequest,
            EKS.ListAssociatedAccessPoliciesResponse
          >(where, "ListAssociatedAccessPolicies", { clusterName, principalArn }),
        ])
        const e = entry.accessEntry
        return {
          principalArn,
          ...(e?.type && { type: e.type }),
          ...(e?.username && { username: e.username }),
          groups: e?.kubernetesGroups ?? [],
          policies: (policies.associatedAccessPolicies ?? []).map((p) => ({
            policyArn: p.policyArn ?? "",
            scope:
              p.accessScope?.type === "namespace"
                ? `namespaces ${(p.accessScope.namespaces ?? []).join(", ")}`
                : "the cluster",
          })),
        }
      }),
    )
  },
}
