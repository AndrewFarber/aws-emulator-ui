import { UnlinkIcon } from "lucide-react"

import type { Vpc, VpcRouteTable } from "@/api/vpc/client"
import {
  useDeleteRoute,
  useDeleteRouteTable,
  useDisassociateRouteTable,
  useVpcRouteTables,
} from "@/api/vpc/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { AddRouteDialog, AssociateSubnetDialog, CreateRouteTableDialog } from "./route-dialogs"

/** A VPC's route tables, each with its subnet associations and routes. */
export function RouteTablesSection({ instance, vpc }: { instance: string; vpc: Vpc }) {
  const tables = useVpcRouteTables(instance, vpc.id)

  let body: React.ReactNode
  if (tables.isPending) {
    body = <Skeleton className="h-24" />
  } else if (tables.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list route tables</AlertTitle>
        <AlertDescription>{errorMessage(tables.error)}</AlertDescription>
      </Alert>
    )
  } else {
    body = tables.data.map((table) => (
      <RouteTableView key={table.id} instance={instance} vpcId={vpc.id} table={table} />
    ))
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <CreateRouteTableDialog instance={instance} vpcId={vpc.id} />
      </div>
      {body}
    </div>
  )
}

function RouteTableView({
  instance,
  vpcId,
  table,
}: {
  instance: string
  vpcId: string
  table: VpcRouteTable
}) {
  const removeTable = useDeleteRouteTable(instance)
  const label = table.main ? `Route table ${table.id} (main)` : `Route table ${table.id}`

  return (
    <section aria-label={label} className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="font-mono text-sm font-medium">{table.id}</h3>
          {table.name && <span className="text-sm text-muted-foreground">{table.name}</span>}
          {table.main && <Badge variant="secondary">Main</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <AddRouteDialog instance={instance} vpcId={vpcId} table={table} />
          <AssociateSubnetDialog instance={instance} vpcId={vpcId} table={table} />
          {!table.main && (
            <ConfirmDelete
              what={`route table ${table.id}`}
              description="This can't be undone. EC2 refuses while a subnet is associated with it."
              onConfirm={() => removeTable.mutateAsync(table.id)}
            />
          )}
        </div>
      </div>
      <Associations instance={instance} table={table} />
      <RoutesTable instance={instance} table={table} />
    </section>
  )
}

/** The subnets a table is associated with; the main table also covers every other subnet. */
function Associations({ instance, table }: { instance: string; table: VpcRouteTable }) {
  const disassociate = useDisassociateRouteTable(instance)
  const subnetAssociations = table.associations.filter((a) => a.subnetId)

  async function end(associationId: string, subnetId: string) {
    try {
      await disassociate.mutateAsync(associationId)
      toast.success(`Disassociated ${subnetId}`)
    } catch (err) {
      toast.error(`Couldn't disassociate ${subnetId}`, { description: errorMessage(err) })
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Subnets:</span>
      {subnetAssociations.length === 0 && (
        <span>{table.main ? "every subnet without a table of its own" : "none"}</span>
      )}
      {subnetAssociations.map((a) => (
        <span key={a.id} className="flex items-center gap-1 font-mono text-xs">
          {a.subnetId}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Disassociate ${a.subnetId}`}
            disabled={disassociate.isPending}
            onClick={() => end(a.id, a.subnetId ?? "")}
          >
            <UnlinkIcon />
          </Button>
        </span>
      ))}
    </div>
  )
}

function RoutesTable({ instance, table }: { instance: string; table: VpcRouteTable }) {
  const removeRoute = useDeleteRoute(instance)
  return (
    <Table aria-label={`Routes of ${table.id}`}>
      <TableHeader>
        <TableRow>
          <TableHead>Destination</TableHead>
          <TableHead>Next hop</TableHead>
          <TableHead>State</TableHead>
          <TableHead>Origin</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {table.routes.map((r) => (
          <TableRow key={r.destination}>
            <TableCell className="font-mono text-xs">{r.destination}</TableCell>
            <TableCell className="font-mono text-xs">{r.nextHop}</TableCell>
            <TableCell>
              <Badge variant={r.state === "blackhole" ? "destructive" : "outline"}>
                {r.state || "—"}
              </Badge>
            </TableCell>
            <TableCell className="text-muted-foreground">{r.origin || "—"}</TableCell>
            <TableCell>
              {r.deletable && (
                <ConfirmDelete
                  what={`route ${r.destination} in ${table.id}`}
                  onConfirm={() =>
                    removeRoute.mutateAsync({ routeTableId: table.id, destination: r.destination })
                  }
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
