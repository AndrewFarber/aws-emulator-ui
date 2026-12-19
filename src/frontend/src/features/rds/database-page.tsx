import { useNavigate, useParams } from "@tanstack/react-router"
import { PlayIcon, RotateCwIcon, SquareIcon } from "lucide-react"

import { type DbInstance, dbIsSettling } from "@/api/rds/client"
import {
  useDbInstance,
  useRebootDbInstance,
  useStartDbInstance,
  useStopDbInstance,
} from "@/api/rds/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { ConnectCard } from "./connect-card"
import { DeleteDatabaseButton } from "./delete-database-button"
import { Events } from "./events"
import { DbStatusBadge, endpointLabel, engineLabel } from "./labels"
import { Logs } from "./logs"
import { ModifyDatabaseDialog } from "./modify-database-dialog"
import { Snapshots } from "./snapshots"

/** One DB instance: its details and how to connect, its snapshots and its events. */
export function DatabasePage() {
  const instance = useHealthyInstance()
  const { db } = useParams({ from: "/rds/databases/$db" })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/rds/databases" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="database-title">
      <PageBreadcrumb crumbs={[{ label: "RDS", onOpen: openList }, { label: db }]} />
      {instance ? (
        <DatabaseView
          instance={instance}
          identifier={db}
          onDeleted={openList}
          onOpen={(next) => navigate({ to: "/rds/databases/$db", params: { db: next } })}
        />
      ) : (
        <h1 id="database-title" className="font-heading text-lg font-medium">
          {db}
        </h1>
      )}
    </section>
  )
}

function DatabaseView({
  instance,
  identifier,
  onDeleted,
  onOpen,
}: {
  instance: string
  identifier: string
  onDeleted: () => void
  onOpen: (identifier: string) => void
}) {
  const details = useDbInstance(instance, identifier)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open database {identifier}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const db = details.data

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="database-title" className="font-heading text-lg font-medium">
              {db.identifier}
            </h1>
            <DbStatusBadge db={db} />
            <span className="text-sm text-muted-foreground">{engineLabel(db)}</span>
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{db.arn}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <LifecycleButtons instance={instance} db={db} />
          <ModifyDatabaseDialog instance={instance} db={db} disabled={db.status !== "available"} />
          <DeleteDatabaseButton instance={instance} db={db} withLabel onDeleted={onDeleted} />
        </div>
      </div>
      <Tabs defaultValue="overview">
        <TabsList aria-label="Database views">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="snapshots">Snapshots</TabsTrigger>
          <TabsTrigger value="logs">Logs</TabsTrigger>
          <TabsTrigger value="events">Events</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="flex flex-col gap-6 pt-3">
          <ConnectCard instance={instance} db={db} />
          <Details db={db} />
        </TabsContent>
        <TabsContent value="snapshots" className="pt-3">
          <Snapshots instance={instance} db={db} onRestored={onOpen} />
        </TabsContent>
        <TabsContent value="logs" className="pt-3">
          <Logs instance={instance} identifier={db.identifier} />
        </TabsContent>
        <TabsContent value="events" className="pt-3">
          <Events instance={instance} identifier={db.identifier} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** Stop or Start (whichever applies) and Reboot; the page polls until the change settles. */
function LifecycleButtons({ instance, db }: { instance: string; db: DbInstance }) {
  const stop = useStopDbInstance(instance)
  const start = useStartDbInstance(instance)
  const reboot = useRebootDbInstance(instance)
  const busy = stop.isPending || start.isPending || reboot.isPending || dbIsSettling(db)

  async function run(action: (identifier: string) => Promise<unknown>, verb: string) {
    try {
      await action(db.identifier)
    } catch (err) {
      toast.error(`Couldn't ${verb} ${db.identifier}`, { description: errorMessage(err) })
    }
  }

  return (
    <>
      {db.status === "stopped" ? (
        <Button variant="outline" disabled={busy} onClick={() => run(start.mutateAsync, "start")}>
          <PlayIcon data-icon="inline-start" />
          Start
        </Button>
      ) : (
        <Button
          variant="outline"
          disabled={busy || db.status !== "available"}
          onClick={() => run(stop.mutateAsync, "stop")}
        >
          <SquareIcon data-icon="inline-start" />
          Stop
        </Button>
      )}
      <Button
        variant="outline"
        disabled={busy || db.status !== "available"}
        onClick={() => run(reboot.mutateAsync, "reboot")}
      >
        <RotateCwIcon data-icon="inline-start" />
        Reboot
      </Button>
    </>
  )
}

function Details({ db }: { db: DbInstance }) {
  const rows = [
    { label: "ARN", value: db.arn },
    { label: "Status", value: db.status },
    { label: "Engine", value: engineLabel(db) },
    { label: "Class", value: db.instanceClass },
    {
      label: "Storage",
      value: `${db.storageGb} GiB${db.storageType ? ` (${db.storageType})` : ""}`,
    },
    { label: "Endpoint", value: endpointLabel(db) },
    { label: "Port", value: db.endpointPort ? String(db.endpointPort) : "—" },
    { label: "Master username", value: db.masterUsername || "—" },
    { label: "Database name", value: db.databaseName ?? "—" },
    {
      label: "Master password",
      value: db.masterSecretArn ? "In Secrets Manager" : "Set at creation",
    },
    { label: "Backup retention", value: `${db.backupRetentionDays} days` },
    { label: "Deletion protection", value: db.deletionProtection ? "On" : "Off" },
    { label: "Publicly accessible", value: db.publiclyAccessible ? "Yes" : "No" },
    { label: "VPC", value: db.vpcId ?? "—" },
    { label: "Subnet group", value: db.subnetGroup ?? "—" },
    { label: "Security groups", value: db.securityGroups.join(", ") || "—" },
    { label: "Availability zone", value: db.availabilityZone ?? "—" },
    { label: "Created", value: db.created ? formatDate(db.created) : "—" },
  ]
  if (db.pendingChanges.length > 0) {
    rows.push({ label: "Pending changes", value: db.pendingChanges.join("; ") })
  }
  return (
    <section aria-labelledby="details-title" className="flex flex-col gap-3">
      <h2 id="details-title" className="font-heading font-medium">
        Details
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
