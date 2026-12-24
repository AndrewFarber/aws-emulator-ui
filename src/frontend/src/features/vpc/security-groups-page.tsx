import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import type { RegionParams } from "@/api/types"

import { useVpcs } from "@/api/vpc/queries"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CreateSecurityGroupDialog } from "./create-security-group-dialog"
import { SecurityGroupTable } from "./security-group-table"

/** The VPC filter's choice that shows every VPC's groups. */
const allVpcs = "all"

/** VPC: every security group, filtered by VPC, with create and delete. */
export function SecurityGroupsPage() {
  const where = useWhere()
  const navigate = useNavigate()
  const [vpcFilter, setVpcFilter] = useState(allVpcs)
  const vpcId = vpcFilter === allVpcs ? undefined : vpcFilter
  const openGroup = (group: string) =>
    navigate({ to: "/vpc/security-groups/$group", params: { group } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="groups-title">
      <PageBreadcrumb crumbs={[{ label: "Security groups" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="groups-title" className="font-heading text-lg font-medium">
          Security groups
        </h1>
        <div className="flex items-center gap-2">
          <VpcFilter where={where} value={vpcFilter} onChange={setVpcFilter} />
          <CreateSecurityGroupDialog where={where} vpcId={vpcId} onCreated={openGroup} />
        </div>
      </div>
      <SecurityGroupTable where={where} vpcId={vpcId} />
    </section>
  )
}

/** Picks the VPC whose groups the list shows, or every VPC. */
function VpcFilter({
  where,
  value,
  onChange,
}: {
  where: RegionParams
  value: string
  onChange: (value: string) => void
}) {
  const vpcs = useVpcs(where)
  const vpcItems = (vpcs.data ?? []).map((v) => ({ value: v.id, label: v.name || v.id }))
  // On the root, so the trigger shows the label before the list first opens.
  const items = [{ value: allVpcs, label: "All VPCs" }, ...vpcItems]
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => onChange((next as string) ?? allVpcs)}
    >
      <SelectTrigger aria-label="Filter by VPC" className="w-64">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={allVpcs} label="All VPCs">
          All VPCs
        </SelectItem>
        {(vpcs.data ?? []).map((v) => (
          <SelectItem key={v.id} value={v.id} label={v.name || v.id}>
            {v.name ? `${v.name} (${v.id})` : v.id}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
