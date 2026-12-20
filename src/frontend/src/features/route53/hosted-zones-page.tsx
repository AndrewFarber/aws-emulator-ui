import { useNavigate } from "@tanstack/react-router"
import { GlobeIcon } from "lucide-react"

import { useHostedZones } from "@/api/route53/queries"
import { CallFailed } from "@/components/call-failed"
import { useHealthyInstance } from "@/components/instance-provider"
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
import { CreateHostedZoneDialog } from "./create-hosted-zone-dialog"
import { DeleteHostedZoneButton } from "./delete-hosted-zone-button"

/** Route 53: the hosted zones, with create and delete. */
export function HostedZonesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openZone = (zone: string) => navigate({ to: "/route53/$zone", params: { zone } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="zones-title">
      <PageBreadcrumb crumbs={[{ label: "Route 53" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="zones-title" className="font-heading text-lg font-medium">
          Hosted zones
        </h1>
        {instance && <CreateHostedZoneDialog instance={instance} onCreated={openZone} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <ZoneTable instance={instance} onOpen={openZone} />}
    </section>
  )
}

function ZoneTable({ instance, onOpen }: { instance: string; onOpen: (zone: string) => void }) {
  const zones = useHostedZones(instance)

  if (zones.isPending) {
    return <ListSkeleton />
  }
  if (zones.isError) {
    return <CallFailed error={zones.error}>Couldn't list hosted zones</CallFailed>
  }
  if (zones.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GlobeIcon />
          </EmptyMedia>
          <EmptyTitle>No hosted zones yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Visibility</TableHead>
          <TableHead className="text-right">Records</TableHead>
          <TableHead>Comment</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {zones.data.map((z) => (
          <TableRow key={z.id}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(z.id)}>
                {z.name}
              </Button>
            </TableCell>
            <TableCell>
              <Badge variant="outline">{z.private ? "Private" : "Public"}</Badge>
            </TableCell>
            <TableCell className="text-right tabular-nums">{z.recordCount}</TableCell>
            <TableCell className="max-w-64 truncate text-muted-foreground">
              {z.comment || "—"}
            </TableCell>
            <TableCell>
              <DeleteHostedZoneButton instance={instance} zone={z} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
