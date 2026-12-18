import { LayersIcon } from "lucide-react"

import type { Vpc } from "@/api/vpc/client"
import { useDeleteSubnet, useVpcSubnets } from "@/api/vpc/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"
import { CreateSubnetDialog } from "./create-subnet-dialog"
import { onOff } from "./labels"
import { NameDialog } from "./name-dialog"

/** A VPC's subnets, with create and delete. */
export function SubnetsSection({ instance, vpc }: { instance: string; vpc: Vpc }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <CreateSubnetDialog instance={instance} vpc={vpc} />
      </div>
      <SubnetTable instance={instance} vpcId={vpc.id} />
    </div>
  )
}

function SubnetTable({ instance, vpcId }: { instance: string; vpcId: string }) {
  const subnets = useVpcSubnets(instance, vpcId)
  const remove = useDeleteSubnet(instance)

  if (subnets.isPending) {
    return <Skeleton className="h-16" />
  }
  if (subnets.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list subnets</AlertTitle>
        <AlertDescription>{errorMessage(subnets.error)}</AlertDescription>
      </Alert>
    )
  }
  if (subnets.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LayersIcon />
          </EmptyMedia>
          <EmptyTitle>No subnets yet</EmptyTitle>
          <EmptyDescription>A subnet holds a range of the VPC's addresses.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Subnets">
      <TableHeader>
        <TableRow>
          <TableHead>Subnet ID</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>IPv4 CIDR</TableHead>
          <TableHead>Availability zone</TableHead>
          <TableHead className="text-right">Available IPs</TableHead>
          <TableHead>Auto-assign public IP</TableHead>
          <TableHead className="w-20">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {subnets.data.map((s) => (
          <TableRow key={s.id}>
            <TableCell className="font-mono text-xs">{s.id}</TableCell>
            <TableCell>{s.name || "—"}</TableCell>
            <TableCell className="font-mono text-xs">{s.cidr}</TableCell>
            <TableCell>{s.availabilityZone}</TableCell>
            <TableCell className="text-right tabular-nums">{s.availableIps}</TableCell>
            <TableCell>{onOff(s.mapPublicIp)}</TableCell>
            <TableCell>
              <div className="flex items-center">
                <NameDialog instance={instance} resourceId={s.id} name={s.name} />
                <ConfirmDelete
                  what={`subnet ${s.id}`}
                  description="This can't be undone. EC2 refuses while network interfaces are in it."
                  onConfirm={() => remove.mutateAsync(s.id)}
                />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
