// A VPC as a map: its subnets in columns by availability zone, each with the
// route table that applies to it and what that table says it is (public,
// private or isolated), as AWS's resource map and the CDK's subnet types put
// it. Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { VpcRouteTable, VpcSubnet } from "../../api/vpc/client.ts"

/**
 * public: a default route to an internet gateway; private: a default route to
 * a NAT gateway (or anything else that isn't the VPC itself); isolated: no
 * default route, so it reaches only the VPC (and its endpoints).
 */
export type SubnetKind = "public" | "private" | "isolated"

/** A subnet on the map, with its route table and what leaves the VPC through it. */
export type MappedSubnet = {
  subnet: VpcSubnet
  /** The table associated with the subnet, else the VPC's main table. */
  routeTable?: VpcRouteTable
  /** Whether the table is the main one because the subnet has none of its own. */
  viaMain: boolean
  kind: SubnetKind
  /** Every next hop besides local (and a route with none): igw-, nat-, vpce- and so on, once each. */
  hops: string[]
}

/** One availability zone's column. */
export type MapColumn = { availabilityZone: string; subnets: MappedSubnet[] }

/** The table that routes a subnet: its own association, else the main table. */
export function routeTableFor(
  subnetId: string,
  tables: VpcRouteTable[],
): { table?: VpcRouteTable; viaMain: boolean } {
  const own = tables.find((t) => t.associations.some((a) => a.subnetId === subnetId))
  if (own) return { table: own, viaMain: false }
  return { table: tables.find((t) => t.main), viaMain: true }
}

/** What a route table makes its subnets, from its IPv4 default route. */
export function subnetKind(table: VpcRouteTable | undefined): SubnetKind {
  const defaultRoute = table?.routes.find((r) => r.destination === "0.0.0.0/0")
  if (!defaultRoute) return "isolated"
  if (defaultRoute.nextHop.startsWith("igw-")) return "public"
  return "private"
}

/** The subnets in columns by availability zone, each column and its subnets sorted. */
export function mapColumns(subnets: VpcSubnet[], tables: VpcRouteTable[]): MapColumn[] {
  const byZone = new Map<string, MappedSubnet[]>()
  for (const subnet of subnets) {
    const { table, viaMain } = routeTableFor(subnet.id, tables)
    const hops = [...new Set((table?.routes ?? []).map((r) => r.nextHop))].filter(
      (hop) => hop !== "local" && hop !== "" && hop !== "—",
    )
    const mapped: MappedSubnet = {
      subnet,
      routeTable: table,
      viaMain,
      kind: subnetKind(table),
      hops,
    }
    const column = byZone.get(subnet.availabilityZone) ?? []
    column.push(mapped)
    byZone.set(subnet.availabilityZone, column)
  }
  const order: Record<SubnetKind, number> = { public: 0, private: 1, isolated: 2 }
  return [...byZone.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([availabilityZone, column]) => ({
      availabilityZone,
      subnets: column.sort(
        (a, b) => order[a.kind] - order[b.kind] || a.subnet.cidr.localeCompare(b.subnet.cidr),
      ),
    }))
}

/** How many subnets of each kind the map has, for its summary line. */
export function kindCounts(columns: MapColumn[]): Record<SubnetKind, number> {
  const counts: Record<SubnetKind, number> = { public: 0, private: 0, isolated: 0 }
  for (const column of columns) for (const s of column.subnets) counts[s.kind] += 1
  return counts
}
