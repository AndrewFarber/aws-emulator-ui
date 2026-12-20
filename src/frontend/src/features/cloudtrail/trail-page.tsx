import { useNavigate, useParams } from "@tanstack/react-router"
import { Trash2Icon } from "lucide-react"

import type { TrailStatus } from "@/api/cloudtrail/client"
import { useDeleteTrail, useTrail, useTrailStatus } from "@/api/cloudtrail/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage, formatDate } from "@/lib/format"
import { LoggingButton } from "./logging-button"
import { TrailEventsRecorded } from "./trail-events-recorded"
import { TrailGeneral } from "./trail-general"
import { TrailLogFiles } from "./trail-log-files"
import { TrailLogs } from "./trail-logs"
import { TrailTags } from "./trail-tags"

/**
 * One trail, in AWS's console's sections: its general settings, its status
 * and deliveries, CloudWatch Logs, what it records, its log files and tags.
 */
export function TrailPage() {
  const instance = useHealthyInstance()
  const { trail } = useParams({ from: "/cloudtrail/trails/$trail" })
  const navigate = useNavigate()
  const openTrails = () => navigate({ to: "/cloudtrail/trails" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="trail-title">
      <PageBreadcrumb
        crumbs={[
          { label: "CloudTrail" },
          { label: "Trails", onOpen: openTrails },
          { label: trail },
        ]}
      />
      {instance ? (
        <TrailView instance={instance} name={trail} onDeleted={openTrails} />
      ) : (
        <h1 id="trail-title" className="font-heading text-lg font-medium">
          {trail}
        </h1>
      )}
    </section>
  )
}

function TrailView({
  instance,
  name,
  onDeleted,
}: {
  instance: string
  name: string
  onDeleted: () => void
}) {
  const details = useTrail(instance, name)
  const status = useTrailStatus(instance, name)
  const deleteTrail = useDeleteTrail(instance)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open trail {name}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const trail = details.data
  const logging = status.data?.logging ?? false

  async function remove() {
    await deleteTrail.mutateAsync(name)
    onDeleted()
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="trail-title" className="font-heading text-lg font-medium break-all">
            {trail.name}
          </h1>
          {status.data &&
            (logging ? (
              <Badge variant="secondary">Logging</Badge>
            ) : (
              <Badge variant="outline">Not logging</Badge>
            ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {status.data && <LoggingButton instance={instance} name={name} logging={logging} />}
          <ConfirmButton
            trigger={<Button variant="outline" size="sm" />}
            title={`Delete trail ${name}?`}
            description="Its log files stay in the bucket. This can't be undone."
            confirmLabel="Delete"
            agentConfirm={`Permanently deletes trail ${name}`}
            done={`Deleted trail ${name}`}
            failed={`Couldn't delete trail ${name}`}
            onConfirm={remove}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete trail
          </ConfirmButton>
        </div>
      </div>
      <TrailGeneral instance={instance} trail={trail} />
      <Status status={status.data} error={status.isError ? status.error : undefined} />
      <TrailLogs instance={instance} trail={trail} />
      <TrailEventsRecorded instance={instance} trail={trail} />
      <TrailLogFiles instance={instance} trail={trail} logging={logging} />
      <TrailTags instance={instance} arn={trail.arn} />
    </div>
  )
}

/** A delivery's time and error, or a dash for one that hasn't happened. */
function Delivery({ time, error }: { time?: string; error?: string }) {
  return (
    <>
      <span>{time ? formatDate(time) : "—"}</span>
      {error && <span className="block text-xs text-destructive">{error}</span>}
    </>
  )
}

/** GetTrailStatus in full: when logging started or stopped, and each kind of delivery. */
function Status({ status, error }: { status?: TrailStatus; error?: Error }) {
  let body: React.ReactNode
  if (error) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the trail's status</AlertTitle>
        <AlertDescription>{errorMessage(error)}</AlertDescription>
      </Alert>
    )
  } else if (!status) {
    body = <Skeleton className="h-16" />
  } else {
    const rows = [
      { label: "Logging started", time: status.started },
      { label: "Logging stopped", time: status.stopped },
      { label: "Log files to S3", time: status.latestDelivery, error: status.latestDeliveryError },
      { label: "Digest files", time: status.latestDigest, error: status.latestDigestError },
      {
        label: "CloudWatch Logs",
        time: status.latestLogsDelivery,
        error: status.latestLogsDeliveryError,
      },
      {
        label: "SNS notification",
        time: status.latestNotification,
        error: status.latestNotificationError,
      },
    ]
    body = (
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">
              <Delivery time={row.time} error={row.error} />
            </dd>
          </div>
        ))}
      </dl>
    )
  }

  return (
    <section aria-labelledby="status-title" className="flex flex-col gap-3">
      <h2 id="status-title" className="font-heading font-medium">
        Status
      </h2>
      <p className="text-sm text-muted-foreground">
        The latest of each delivery; read again every 30 seconds. AWS delivers log files about five
        minutes after a call.
      </p>
      {body}
    </section>
  )
}
