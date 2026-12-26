import { CheckIcon, XIcon } from "lucide-react"

import { useForgetInstance } from "@/api/queries"
import type { InstanceStatus, RunsAs } from "@/api/types"
import {
  cannotStartText,
  StartInstanceButton,
  StopInstanceButton,
  useCannotStart,
} from "@/components/instance-controls"
import { useInstanceChoice } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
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
import { releaseText, releaseWords } from "@/features/catalog/coverage"
import { errorMessage, formatDate } from "@/lib/format"
import { LogView } from "./log-view"

/** Every instance, which one the pages work on, and its details and log. */
export function InstancesPage() {
  const { instances, current } = useInstanceChoice()
  const cannotStart = useCannotStart()
  return (
    <section className="flex flex-col gap-6" aria-labelledby="instances-title">
      <PageBreadcrumb crumbs={[{ label: "Instances" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="instances-title" className="font-heading font-medium text-lg">
          Instances
        </h1>
        <StartInstanceButton />
      </div>
      {cannotStart && <p className="text-muted-foreground text-sm">{cannotStartText}</p>}

      {instances === undefined ? (
        <Skeleton className="h-24" />
      ) : instances.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No instances</EmptyTitle>
            <EmptyDescription>
              Start one here, or run <code>aws-emulator -p 9297 --telemetry off</code> yourself.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <InstanceTable instances={instances} currentId={current?.id} />
      )}

      {current && (
        <div className="flex flex-col gap-4">
          <h2 className="font-heading font-medium">{current.id}</h2>
          <Details instance={current} />
          {current.ownership === "managed" && (
            <div className="flex flex-col gap-2">
              <h3 className="font-heading font-medium text-sm">Output</h3>
              <LogView instance={current.id} />
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function InstanceTable({
  instances,
  currentId,
}: {
  instances: InstanceStatus[]
  currentId?: string
}) {
  const { choose } = useInstanceChoice()
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Instance</TableHead>
          <TableHead>Release</TableHead>
          <TableHead>Health</TableHead>
          <TableHead>Ownership</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {instances.map((instance) => {
          const isCurrent = instance.id === currentId
          return (
            <TableRow key={instance.id}>
              <TableCell className="font-mono text-xs">{instance.id}</TableCell>
              <TableCell>{releaseWords(instance.release, instance.catalog) ?? "—"}</TableCell>
              <TableCell>
                {instance.healthy ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckIcon className="size-4 text-emerald-600" aria-hidden="true" />
                    ok
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <XIcon className="size-4" aria-hidden="true" />
                    {instance.process?.state ?? "down"}
                  </span>
                )}
              </TableCell>
              <TableCell>
                <Badge variant={instance.ownership === "managed" ? "secondary" : "outline"}>
                  {instance.ownership}
                </Badge>
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-2">
                  <Button
                    variant={isCurrent ? "secondary" : "outline"}
                    size="sm"
                    disabled={isCurrent}
                    aria-pressed={isCurrent}
                    onClick={() => choose(instance.id)}
                  >
                    {isCurrent ? "In use" : "Use"}
                  </Button>
                  <Actions instance={instance} />
                </div>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

/** Stop for a running managed instance; forget for anything not running here. */
function Actions({ instance }: { instance: InstanceStatus }) {
  const forget = useForgetInstance()
  const state = instance.process?.state
  const active = state === "starting" || state === "running" || state === "stopping"

  if (instance.ownership === "managed" && active) {
    return <StopInstanceButton instance={instance} />
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={forget.isPending}
      onClick={async () => {
        try {
          await forget.mutateAsync(instance.id)
        } catch (err) {
          toast.error(`Couldn't forget ${instance.id}`, { description: errorMessage(err) })
        }
      }}
    >
      Forget
    </Button>
  )
}

/** How a managed instance runs, in words. */
const runsAsText: Record<RunsAs, string> = {
  process: "a process (the aws-emulator on your PATH)",
  container: "a container (Docker)",
}

function Details({ instance }: { instance: InstanceStatus }) {
  const rows: Array<[string, React.ReactNode]> = [
    ["Release", releaseText(instance.release, instance.catalog)],
    ["Ownership", instance.ownership],
  ]
  if (instance.runsAs) {
    rows.push(["Runs as", runsAsText[instance.runsAs]])
  }
  rows.push(["Endpoint", instance.endpoint ?? "—"])
  rows.push(["Run folder's region", instance.region ?? "—"])
  rows.push(["Run folder", instance.runDir ?? "—"])
  if (instance.process?.pid) {
    rows.push(["PID", instance.process.pid])
  }
  if (instance.process?.started) {
    rows.push(["Started", formatDate(instance.process.started)])
  }
  if (instance.process?.error) {
    rows.push(["Last run", instance.process.error])
  }
  if (instance.error && !instance.healthy) {
    rows.push(["Health check", instance.error])
  }
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-all font-mono text-xs leading-5">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground text-sm">
        {instance.ownership === "external"
          ? "AWS Emulator UI didn't start this instance, so it never stops it. Its log goes wherever it was started."
          : "AWS Emulator UI started this instance; it stops when you stop it or quit AWS Emulator UI. Its state lives in memory."}
      </p>
    </div>
  )
}
