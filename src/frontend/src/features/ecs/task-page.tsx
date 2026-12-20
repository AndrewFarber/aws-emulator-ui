import { useNavigate, useParams } from "@tanstack/react-router"
import { SquareIcon } from "lucide-react"

import { type ContainerDefinition, logStream, stoppedBadly, type Task } from "@/api/ecs/map"
import { useRevision, useStopTask, useTask, useTaskLogs } from "@/api/ecs/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { errorMessage, formatDate } from "@/lib/format"
import { TaskStatusBadge } from "./task-status"

/** One task: why it stopped, its containers, and each container's logs. */
export function TaskPage() {
  const instance = useHealthyInstance()
  const { cluster, task } = useParams({ from: "/ecs/clusters/$cluster/tasks/$task" })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/ecs/clusters" })
  const openCluster = () =>
    navigate({ to: "/ecs/clusters/$cluster", params: { cluster }, search: { tab: "tasks" } })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="task-title">
      <PageBreadcrumb
        crumbs={[
          { label: "ECS" },
          { label: "Clusters", onOpen: openList },
          { label: cluster, onOpen: openCluster },
          { label: `Task ${task.slice(0, 12)}…` },
        ]}
      />
      {instance ? (
        <TaskView instance={instance} cluster={cluster} id={task} />
      ) : (
        <h1 id="task-title" className="font-mono text-lg font-medium">
          {task}
        </h1>
      )}
    </section>
  )
}

function TaskView({ instance, cluster, id }: { instance: string; cluster: string; id: string }) {
  const described = useTask(instance, cluster, id)
  const definition = useRevision(instance, described.data?.revision)
  const stop = useStopTask(instance, cluster)
  if (described.isPending) return <Skeleton className="h-32" />
  if (described.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t open task {id}</AlertTitle>
        <AlertDescription>{errorMessage(described.error)}</AlertDescription>
      </Alert>
    )
  }
  const t = described.data
  const running = t.lastStatus !== "STOPPED"
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="task-title" className="font-mono text-lg font-medium">
              {t.id}
            </h1>
            <TaskStatusBadge status={t.lastStatus} />
          </div>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono text-xs">{t.revision}</span>
            {t.started && ` · started ${formatDate(t.started)}`}
            {t.stopped && ` · stopped ${formatDate(t.stopped)}`}
            {t.privateIp && ` · ${t.privateIp}`}
            {t.startedBy && ` · started by ${t.startedBy}`}
          </p>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{t.arn}</p>
            <CopyButton text={t.arn} what="task ARN" />
          </div>
        </div>
        {running && t.desiredStatus !== "STOPPED" && (
          <ConfirmButton
            trigger={<Button variant="outline" />}
            title="Stop this task?"
            description="Its containers get SIGTERM, then SIGKILL."
            confirmLabel="Stop"
            agentConfirm={`Stops task ${t.id}`}
            done="Stopping the task"
            failed="Couldn't stop the task"
            onConfirm={() => stop.mutateAsync(t.id)}
          >
            <SquareIcon data-icon="inline-start" />
            Stop
          </ConfirmButton>
        )}
      </div>
      {t.stopCode && (
        <Alert variant={stoppedBadly(t) ? "destructive" : "default"}>
          <AlertTitle>{t.stopCode}</AlertTitle>
          {t.stoppedReason && (
            <AlertDescription className="break-all">{t.stoppedReason}</AlertDescription>
          )}
        </Alert>
      )}
      {t.lastStatus === "PENDING" && (
        <p className="text-sm text-muted-foreground">
          Pending. On this release, a task without a public IP stays pending.
        </p>
      )}
      <Containers task={t} />
      {definition.data?.definition.containers.map((c) => (
        <ContainerLogs key={c.name} instance={instance} task={t} container={c} />
      ))}
    </div>
  )
}

function Containers({ task }: { task: Task }) {
  return (
    <Table aria-label="Containers">
      <TableHeader>
        <TableRow>
          <TableHead>Container</TableHead>
          <TableHead>Image</TableHead>
          <TableHead>Last status</TableHead>
          <TableHead className="text-right">Exit code</TableHead>
          <TableHead>Reason</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {task.containers.map((c) => (
          <TableRow key={c.name}>
            <TableCell className="font-medium">{c.name}</TableCell>
            <TableCell className="font-mono text-xs">{c.image}</TableCell>
            <TableCell>
              <TaskStatusBadge status={c.lastStatus} />
            </TableCell>
            <TableCell className="text-right tabular-nums">{c.exitCode ?? "—"}</TableCell>
            <TableCell className="max-w-md text-sm break-all">{c.reason ?? "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** A container's log events for this task, from its awslogs stream; read again while it runs. */
function ContainerLogs({
  instance,
  task,
  container,
}: {
  instance: string
  task: Task
  container: ContainerDefinition
}) {
  const stream = container.logs ? logStream(container.logs, container.name, task.id) : undefined
  const events = useTaskLogs(
    instance,
    container.logs?.group ?? "",
    stream,
    task.lastStatus !== "STOPPED",
  )
  return (
    <section aria-label={`Logs of ${container.name}`} className="flex flex-col gap-2">
      <h2 className="font-medium">Logs of {container.name}</h2>
      {!container.logs ? (
        <p className="text-sm text-muted-foreground">
          It doesn&apos;t log to CloudWatch Logs (no awslogs driver).
        </p>
      ) : !stream ? (
        <p className="text-sm text-muted-foreground">
          Its awslogs has no stream prefix, so the stream is named by container ID.
        </p>
      ) : events.isPending ? (
        <Skeleton className="h-16" />
      ) : events.isError ? (
        <p className="text-sm text-muted-foreground">
          No log stream {container.logs.group} › {stream} yet.
        </p>
      ) : events.data.events.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing logged yet.</p>
      ) : (
        <pre className="max-h-80 overflow-auto rounded-lg border bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
          {events.data.events.map((e) => e.message).join("\n")}
        </pre>
      )}
    </section>
  )
}
