import { useNavigate } from "@tanstack/react-router"
import { FootprintsIcon } from "lucide-react"

import { useResourceTypeCoverage } from "@/api/cloudformation/queries"
import type { Trail } from "@/api/cloudtrail/client"
import { useDeleteTrail, useTrailStatus, useTrails } from "@/api/cloudtrail/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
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
import { errorMessage, formatDate } from "@/lib/format"
import { CreateTrailDialog } from "./create-trail-dialog"
import { LoggingButton } from "./logging-button"

/** CloudTrail's trails: where each delivers its log files, and whether it's logging. */
export function TrailsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openTrail = (trail: string) =>
    navigate({ to: "/cloudtrail/trails/$trail", params: { trail } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="trails-title">
      <PageBreadcrumb crumbs={[{ label: "CloudTrail" }, { label: "Trails" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="trails-title" className="font-heading text-lg font-medium">
          Trails
        </h1>
        {instance && <CreateTrailDialog instance={instance} onCreated={openTrail} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <StackTrailNote instance={instance} />}
      {instance && <TrailTable instance={instance} onOpen={openTrail} />}
    </section>
  )
}

/**
 * A stack's AWS::CloudTrail::Trail deploys nothing on a release that doesn't
 * create it; the note says so, from the engine's coverage (ontology rule 5).
 */
function StackTrailNote({ instance }: { instance: string }) {
  const coverage = useResourceTypeCoverage(instance)
  const trailType = coverage.data?.find((t) => t.resourceType === "AWS::CloudTrail::Trail")
  if (!trailType || trailType.created) {
    return null
  }
  return (
    <Alert>
      <AlertTitle>This release doesn't create AWS::CloudTrail::Trail</AlertTitle>
      <AlertDescription>
        A stack's trail (the CDK's cloudtrail.Trail) deploys nothing here. To stand in for it,
        create a trail with the same bucket and prefix, then set what it records on its page.
      </AlertDescription>
    </Alert>
  )
}

function TrailTable({ instance, onOpen }: { instance: string; onOpen: (name: string) => void }) {
  const trails = useTrails(instance)

  if (trails.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (trails.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list trails</AlertTitle>
        <AlertDescription>{errorMessage(trails.error)}</AlertDescription>
      </Alert>
    )
  }
  if (trails.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FootprintsIcon />
          </EmptyMedia>
          <EmptyTitle>No trails yet</EmptyTitle>
          <EmptyDescription>
            Create a trail and start its logging: CloudTrail then writes each recorded event to a
            log file in the trail's S3 bucket. The event history needs no trail.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Trails">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>S3 bucket</TableHead>
          <TableHead>Multi-region</TableHead>
          <TableHead>Logging</TableHead>
          <TableHead>Latest delivery</TableHead>
          <TableHead className="w-40">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {trails.data.map((trail) => (
          <TrailRow key={trail.arn} instance={instance} trail={trail} onOpen={onOpen} />
        ))}
      </TableBody>
    </Table>
  )
}

function TrailRow({
  instance,
  trail,
  onOpen,
}: {
  instance: string
  trail: Trail
  onOpen: (name: string) => void
}) {
  const status = useTrailStatus(instance, trail.name)
  const deleteTrail = useDeleteTrail(instance)

  return (
    <TableRow>
      <TableCell className="max-w-72">
        <Button
          variant="link"
          className="h-auto max-w-full px-0"
          onClick={() => onOpen(trail.name)}
        >
          <span className="truncate">{trail.name}</span>
        </Button>
        <div className="font-mono text-xs text-muted-foreground break-all">{trail.arn}</div>
      </TableCell>
      <TableCell>
        <div className="font-mono text-xs">{trail.bucket}</div>
        {trail.keyPrefix && (
          <div className="text-xs text-muted-foreground">Prefix: {trail.keyPrefix}</div>
        )}
      </TableCell>
      <TableCell>{trail.multiRegion ? "Yes" : "No"}</TableCell>
      <TableCell>
        {status.isPending && <Skeleton className="h-5 w-12" />}
        {status.isError && <span title={errorMessage(status.error)}>?</span>}
        {status.data &&
          (status.data.logging ? (
            <Badge variant="secondary">On</Badge>
          ) : (
            <Badge variant="outline">Off</Badge>
          ))}
      </TableCell>
      <TableCell className="max-w-md">
        <div className="text-muted-foreground">
          {status.data?.latestDelivery ? formatDate(status.data.latestDelivery) : "—"}
        </div>
        {status.data?.latestDeliveryError && (
          <div className="text-xs text-destructive">{status.data.latestDeliveryError}</div>
        )}
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {status.data && (
            <LoggingButton instance={instance} name={trail.name} logging={status.data.logging} />
          )}
          <ConfirmDelete
            what={`trail ${trail.name}`}
            description="Its log files stay in the bucket. This can't be undone."
            onConfirm={() => deleteTrail.mutateAsync(trail.name)}
          />
        </div>
      </TableCell>
    </TableRow>
  )
}
