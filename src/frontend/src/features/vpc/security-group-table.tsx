import { useNavigate } from "@tanstack/react-router"
import { ShieldIcon } from "lucide-react"

import { useDeleteSecurityGroup, useSecurityGroups } from "@/api/vpc/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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

/**
 * Security groups, every VPC's or with vpcId only that VPC's. Each group ID
 * opens the group's page; every group but a VPC's default one can be deleted.
 */
export function SecurityGroupTable({ instance, vpcId }: { instance: string; vpcId?: string }) {
  const groups = useSecurityGroups(instance, vpcId)
  const remove = useDeleteSecurityGroup(instance)
  const navigate = useNavigate()
  const openGroup = (group: string) =>
    navigate({ to: "/vpc/security-groups/$group", params: { group } })
  const openVpc = (vpc: string) => navigate({ to: "/vpc/vpcs/$vpc", params: { vpc } })

  if (groups.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (groups.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list security groups</AlertTitle>
        <AlertDescription>{errorMessage(groups.error)}</AlertDescription>
      </Alert>
    )
  }
  if (groups.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ShieldIcon />
          </EmptyMedia>
          <EmptyTitle>No security groups</EmptyTitle>
          <EmptyDescription>Every VPC comes with a default one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Security groups">
      <TableHeader>
        <TableRow>
          <TableHead>Group ID</TableHead>
          <TableHead>Name</TableHead>
          {!vpcId && <TableHead>VPC</TableHead>}
          <TableHead>Description</TableHead>
          <TableHead className="text-right">Inbound rules</TableHead>
          <TableHead className="text-right">Outbound rules</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {groups.data.map((g) => (
          <TableRow key={g.id}>
            <TableCell>
              <Button
                variant="link"
                className="h-auto px-0 font-mono"
                onClick={() => openGroup(g.id)}
              >
                {g.id}
              </Button>
            </TableCell>
            <TableCell>
              <div className="flex items-center gap-2">
                {g.name}
                {g.isDefault && <Badge variant="secondary">Default</Badge>}
              </div>
            </TableCell>
            {!vpcId && (
              <TableCell>
                <Button
                  variant="link"
                  className="h-auto px-0 font-mono text-xs"
                  aria-label={`Open VPC ${g.vpcId}`}
                  onClick={() => openVpc(g.vpcId)}
                >
                  {g.vpcId}
                </Button>
              </TableCell>
            )}
            <TableCell className="max-w-64 truncate text-muted-foreground">
              {g.description || "—"}
            </TableCell>
            <TableCell className="text-right tabular-nums">{g.inboundRules}</TableCell>
            <TableCell className="text-right tabular-nums">{g.outboundRules}</TableCell>
            <TableCell>
              {!g.isDefault && (
                <ConfirmDelete
                  what={`security group ${g.name}`}
                  description="This can't be undone. EC2 refuses while another group's rule names it, or a network interface uses it."
                  onConfirm={() => remove.mutateAsync(g.id)}
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
