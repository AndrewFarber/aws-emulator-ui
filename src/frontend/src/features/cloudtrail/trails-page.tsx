import { FootprintsIcon } from "lucide-react"

import type { Trail } from "@/api/cloudtrail/client"
import {
  useDeleteTrail,
  useSetTrailLogging,
  useTrailLatestLogFile,
  useTrailStatus,
  useTrails,
} from "@/api/cloudtrail/queries"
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
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { CreateTrailDialog } from "./create-trail-dialog"

/** CloudTrail's trails: where each delivers its log files, and whether it's logging. */
export function TrailsPage() {
  const instance = useHealthyInstance()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="trails-title">
      <PageBreadcrumb crumbs={[{ label: "CloudTrail" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="trails-title" className="font-heading text-lg font-medium">
          Trails
        </h1>
        {instance && <CreateTrailDialog instance={instance} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <TrailTable instance={instance} />}
    </section>
  )
}

function TrailTable({ instance }: { instance: string }) {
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
            log file in the trail's S3 bucket.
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
          <TrailRow key={trail.arn} instance={instance} trail={trail} />
        ))}
      </TableBody>
    </Table>
  )
}

function TrailRow({ instance, trail }: { instance: string; trail: Trail }) {
  const status = useTrailStatus(instance, trail.name)
  const deleteTrail = useDeleteTrail(instance)

  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{trail.name}</div>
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
        {status.data?.latestDelivery && <LatestLogFile instance={instance} trail={trail} />}
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {status.data && (
            <LoggingButton instance={instance} trail={trail} logging={status.data.logging} />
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

/** The key of the newest log file the trail wrote to its bucket. */
function LatestLogFile({ instance, trail }: { instance: string; trail: Trail }) {
  const file = useTrailLatestLogFile(instance, trail)
  if (!file.data) {
    return null
  }
  return (
    <div className="font-mono text-xs break-all" title="The newest log file in the bucket">
      {file.data}
    </div>
  )
}

/** Starts or stops a trail's logging, whichever it isn't doing. */
function LoggingButton({
  instance,
  trail,
  logging,
}: {
  instance: string
  trail: Trail
  logging: boolean
}) {
  const setLogging = useSetTrailLogging(instance)
  const label = logging ? "Stop logging" : "Start logging"

  async function toggle() {
    try {
      await setLogging.mutateAsync({ name: trail.name, logging: !logging })
    } catch (err) {
      toast.error(`Couldn't ${label.toLowerCase()} for trail ${trail.name}`, {
        description: errorMessage(err),
      })
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={`${label} for trail ${trail.name}`}
      disabled={setLogging.isPending}
      onClick={toggle}
    >
      {label}
    </Button>
  )
}
