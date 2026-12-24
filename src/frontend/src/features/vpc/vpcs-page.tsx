import { useNavigate } from "@tanstack/react-router"
import { NetworkIcon } from "lucide-react"
import type { RegionParams } from "@/api/types"

import { useVpcs } from "@/api/vpc/queries"
import { CallFailed } from "@/components/call-failed"
import { useWhere } from "@/components/instance-provider"
import { ListSkeleton } from "@/components/list-skeleton"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { CreateVpcDialog } from "./create-vpc-dialog"
import { DeleteVpcButton } from "./delete-vpc-button"
import { onOff } from "./labels"

/** VPC: every VPC, with create and delete. */
export function VpcsPage() {
  const where = useWhere()
  const navigate = useNavigate()
  const openVpc = (vpc: string) => navigate({ to: "/vpc/vpcs/$vpc", params: { vpc } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="vpcs-title">
      <PageBreadcrumb crumbs={[{ label: "VPCs" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="vpcs-title" className="font-heading text-lg font-medium">
          VPCs
        </h1>
        <CreateVpcDialog where={where} onCreated={openVpc} />
      </div>
      <VpcTable where={where} onOpen={openVpc} />
    </section>
  )
}

function VpcTable({ where, onOpen }: { where: RegionParams; onOpen: (vpc: string) => void }) {
  const vpcs = useVpcs(where)

  if (vpcs.isPending) {
    return <ListSkeleton />
  }
  if (vpcs.isError) {
    return <CallFailed error={vpcs.error}>Couldn't list VPCs</CallFailed>
  }
  if (vpcs.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <NetworkIcon />
          </EmptyMedia>
          <EmptyTitle>No VPCs yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>VPC ID</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>IPv4 CIDR</TableHead>
          <TableHead>State</TableHead>
          <TableHead>DNS hostnames</TableHead>
          <TableHead>DNS resolution</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {vpcs.data.map((v) => (
          <TableRow key={v.id}>
            <TableCell>
              <div className="flex items-center gap-2">
                <Button
                  variant="link"
                  className="h-auto px-0 font-mono"
                  onClick={() => onOpen(v.id)}
                >
                  {v.id}
                </Button>
                {v.isDefault && <Badge variant="secondary">Default</Badge>}
              </div>
            </TableCell>
            <TableCell>{v.name || "—"}</TableCell>
            <TableCell className="font-mono text-xs">{v.cidrs.join(", ")}</TableCell>
            <TableCell>
              <Badge variant="outline">{v.state}</Badge>
            </TableCell>
            <TableCell>{onOff(v.dnsHostnames)}</TableCell>
            <TableCell>{onOff(v.dnsSupport)}</TableCell>
            <TableCell>
              <DeleteVpcButton where={where} vpcId={v.id} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
