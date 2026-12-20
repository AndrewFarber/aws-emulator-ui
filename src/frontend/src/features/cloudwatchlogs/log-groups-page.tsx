import { useNavigate } from "@tanstack/react-router"
import { ScrollTextIcon } from "lucide-react"
import { useState } from "react"

import { useDeleteLogGroup, useLogGroups } from "@/api/cloudwatchlogs/queries"
import { CallFailed } from "@/components/call-failed"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { ListSkeleton } from "@/components/list-skeleton"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatFileSize } from "@/lib/format"
import { CreateLogGroupDialog } from "./create-log-group-dialog"
import { formatMillis, retentionLabel } from "./format"

/** CloudWatch Logs: the log groups, filtered by what their names contain. */
export function LogGroupsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openGroup = (group: string) => navigate({ to: "/cloudwatchlogs/$group", params: { group } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="log-groups-title">
      <PageBreadcrumb crumbs={[{ label: "CloudWatch Logs" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="log-groups-title" className="font-heading text-lg font-medium">
          Log groups
        </h1>
        {instance && <CreateLogGroupDialog instance={instance} onCreated={openGroup} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <LogGroupTable instance={instance} onOpen={openGroup} />}
    </section>
  )
}

function LogGroupTable({
  instance,
  onOpen,
}: {
  instance: string
  onOpen: (group: string) => void
}) {
  const [contains, setContains] = useState("")
  const trimmed = contains.trim()
  const groups = useLogGroups(instance, trimmed)
  const deleteGroup = useDeleteLogGroup(instance)

  let body: React.ReactNode
  if (groups.isPending) {
    body = <ListSkeleton />
  } else if (groups.isError) {
    body = <CallFailed error={groups.error}>Couldn't list log groups</CallFailed>
  } else if (groups.data.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ScrollTextIcon />
          </EmptyMedia>
          <EmptyTitle>{trimmed ? `No names contain ${trimmed}` : "No log groups yet"}</EmptyTitle>
          <EmptyDescription>
            Create one here, or deploy a stack whose functions write logs.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Retention</TableHead>
            <TableHead className="text-right">Stored</TableHead>
            <TableHead>Created</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.data.map((g) => (
            <TableRow key={g.name}>
              <TableCell className="max-w-96">
                <Button
                  variant="link"
                  className="h-auto max-w-full px-0"
                  onClick={() => onOpen(g.name)}
                >
                  <span className="truncate">{g.name}</span>
                </Button>
              </TableCell>
              <TableCell>{retentionLabel(g.retentionDays)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatFileSize(g.storedBytes)}
              </TableCell>
              <TableCell className="text-muted-foreground">{formatMillis(g.created)}</TableCell>
              <TableCell>
                <ConfirmDelete
                  what={`log group "${g.name}"`}
                  description="Its streams and their events are deleted with it."
                  onConfirm={() => deleteGroup.mutateAsync(g.name)}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Input
        aria-label="Name contains"
        placeholder="Name contains, e.g. /aws/lambda/ or orders"
        autoComplete="off"
        spellCheck={false}
        value={contains}
        onValueChange={(value) => setContains(value)}
      />
      {body}
    </div>
  )
}
