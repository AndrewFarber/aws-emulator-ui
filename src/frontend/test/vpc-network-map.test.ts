// A VPC as a map (features/vpc/network-map.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import type { VpcRoute, VpcRouteTable, VpcSubnet } from "../src/api/vpc/client.ts"
import {
  kindCounts,
  mapColumns,
  routeTableFor,
  subnetKind,
} from "../src/features/vpc/network-map.ts"

function route(destination: string, nextHop: string): VpcRoute {
  return {
    destination,
    nextHop,
    state: "active",
    origin: "CreateRoute",
    deletable: nextHop !== "local",
  }
}
function subnet(id: string, cidr: string, availabilityZone: string): VpcSubnet {
  return { id, name: "", cidr, availabilityZone, availableIps: 251, mapPublicIp: false }
}
const local = route("10.0.0.0/16", "local")
const main: VpcRouteTable = {
  id: "rtb-main",
  name: "",
  main: true,
  associations: [{ id: "rtbassoc-main", main: true }],
  routes: [local],
}
const publicTable: VpcRouteTable = {
  id: "rtb-public",
  name: "",
  main: false,
  associations: [{ id: "rtbassoc-1", subnetId: "subnet-a1", main: false }],
  routes: [local, route("0.0.0.0/0", "igw-1")],
}
const privateTable: VpcRouteTable = {
  id: "rtb-private",
  name: "",
  main: false,
  associations: [
    { id: "rtbassoc-2", subnetId: "subnet-a2", main: false },
    { id: "rtbassoc-3", subnetId: "subnet-b2", main: false },
  ],
  routes: [local, route("0.0.0.0/0", "nat-1"), route("pl-63a5400a", "vpce-1")],
}
const tables = [main, publicTable, privateTable]

test("a subnet's own table, else the main one", () => {
  assert.deepEqual(routeTableFor("subnet-a1", tables), { table: publicTable, viaMain: false })
  assert.deepEqual(routeTableFor("subnet-x", tables), { table: main, viaMain: true })
})

test("public through an internet gateway, private through anything else, isolated without", () => {
  assert.equal(subnetKind(publicTable), "public")
  assert.equal(subnetKind(privateTable), "private")
  assert.equal(subnetKind(main), "isolated")
  assert.equal(subnetKind(undefined), "isolated")
})

test("columns by zone, public first; each subnet's hops besides local", () => {
  const columns = mapColumns(
    [
      subnet("subnet-b2", "10.0.3.0/24", "us-east-1b"),
      subnet("subnet-a2", "10.0.2.0/24", "us-east-1a"),
      subnet("subnet-a1", "10.0.1.0/24", "us-east-1a"),
      subnet("subnet-a3", "10.0.0.0/24", "us-east-1a"),
    ],
    tables,
  )
  assert.deepEqual(
    columns.map((c) => [c.availabilityZone, c.subnets.map((s) => [s.subnet.id, s.kind])]),
    [
      [
        "us-east-1a",
        [
          ["subnet-a1", "public"],
          ["subnet-a2", "private"],
          ["subnet-a3", "isolated"],
        ],
      ],
      ["us-east-1b", [["subnet-b2", "private"]]],
    ],
  )
  assert.deepEqual(columns[0]?.subnets[1]?.hops, ["nat-1", "vpce-1"])
  assert.equal(columns[0]?.subnets[2]?.viaMain, true)
  assert.deepEqual(kindCounts(columns), { public: 1, private: 2, isolated: 1 })
})
