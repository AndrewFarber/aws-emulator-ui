import { byNewest } from "@/api/ecs/map"
import { useStopTask, useTasks } from "@/api/ecs/queries"
import { ConfirmButton } from "@/components/confirm-button"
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

/**
 * A cluster's tasks, running and stopped together, newest first: a stopped
 * one shows why on its row, not behind a filter as AWS's console has it.
 */
export function TasksTab({
  instance,
  cluster,
  onOpen,
}: {
  instance: string
  cluster: string
  onOpen: (id: string) => void
}) {
  const tasks = useTasks(instance, cluster)
  const stop = useStopTask(instance, cluster)
  if (tasks.isPending) return <Skeleton className="h-24" />
  if (tasks.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list tasks</AlertTitle>
        <AlertDescription>{errorMessage(tasks.error)}</AlertDescription>
      </Alert>
    )
  }
  if (tasks.data.length === 0) {
    return <p className="text-sm text-muted-foreground">No tasks. Run task starts one.</p>
  }
  return (
    <Table aria-label="Tasks">
      <TableHeader>
        <TableRow>
          <TableHead>Task</TableHead>
          <TableHead>Task definition</TableHead>
          <TableHead>Last status</TableHead>
          <TableHead>Why it stopped</TableHead>
          <TableHead>Created</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...tasks.data].sort(byNewest).map((t) => (
          <TableRow key={t.arn}>
            <TableCell>
              <Button
                variant="link"
                className="h-auto px-0 font-mono text-xs"
                onClick={() => onOpen(t.id)}
              >
                {t.id.slice(0, 12)}…
              </Button>
            </TableCell>
            <TableCell className="font-mono text-xs">{t.revision}</TableCell>
            <TableCell>
              <TaskStatusBadge status={t.lastStatus} />
            </TableCell>
            <TableCell className="max-w-md text-sm">
              {t.stopCode ? (
                <span className="line-clamp-2" title={t.stoppedReason}>
                  <span className="font-medium">{t.stopCode}</span>
                  {t.containers.some((c) => c.exitCode !== undefined) &&
                    ` · exit ${t.containers.map((c) => c.exitCode ?? "—").join(", ")}`}
                  {t.stoppedReason && (
                    <span className="text-muted-foreground"> · {t.stoppedReason}</span>
                  )}
                </span>
              ) : (
                "—"
              )}
            </TableCell>
            <TableCell className="text-sm whitespace-nowrap">
              {t.created ? formatDate(t.created) : "—"}
            </TableCell>
            <TableCell>
              {t.lastStatus !== "STOPPED" && t.desiredStatus !== "STOPPED" && (
                <ConfirmButton
                  trigger={<Button variant="ghost" size="sm" />}
                  title="Stop this task?"
                  description="Its containers get SIGTERM, then SIGKILL."
                  confirmLabel="Stop"
                  agentConfirm={`Stops task ${t.id}`}
                  done="Stopping the task"
                  failed="Couldn't stop the task"
                  onConfirm={() => stop.mutateAsync(t.id)}
                >
                  Stop
                </ConfirmButton>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
