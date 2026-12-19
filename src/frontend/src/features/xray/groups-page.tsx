import { useNavigate } from "@tanstack/react-router"
import { ListFilterIcon, RouteIcon } from "lucide-react"

import type { XRayGroup } from "@/api/xray/client"
import { useDeleteXRayGroup, useXRayGroups } from "@/api/xray/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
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
import { errorMessage } from "@/lib/format"
import { CreateGroupDialog, EditGroupDialog } from "./group-dialogs"
import { isDefaultGroup } from "./groups"

/** X-Ray: its groups, each a name and a filter expression; create, edit, clone, delete. */
export function GroupsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="groups-title">
      <PageBreadcrumb
        crumbs={[
          { label: "X-Ray", onOpen: () => navigate({ to: "/xray/traces" }) },
          { label: "Groups" },
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="groups-title" className="font-heading text-lg font-medium">
          Groups
        </h1>
        {instance && <CreateGroupDialog instance={instance} />}
      </div>
      <p className="text-sm text-muted-foreground">
        A group gathers the traces its filter expression matches as they arrive. Pick one on Traces
        to see only its traces.
      </p>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <GroupTable instance={instance} />}
    </section>
  )
}

function GroupTable({ instance }: { instance: string }) {
  const groups = useXRayGroups(instance)

  if (groups.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (groups.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list groups</AlertTitle>
        <AlertDescription>{errorMessage(groups.error)}</AlertDescription>
      </Alert>
    )
  }
  if (groups.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ListFilterIcon />
          </EmptyMedia>
          <EmptyTitle>No groups yet</EmptyTitle>
          <EmptyDescription>
            Create one here, or deploy a stack with an AWS::XRay::Group.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Groups">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Filter expression</TableHead>
          <TableHead>Insights</TableHead>
          <TableHead>Notifications</TableHead>
          <TableHead>ARN</TableHead>
          <TableHead className="w-36">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {groups.data.map((group) => (
          <GroupRow key={group.arn || group.name} instance={instance} group={group} />
        ))}
      </TableBody>
    </Table>
  )
}

function GroupRow({ instance, group }: { instance: string; group: XRayGroup }) {
  const navigate = useNavigate()
  const remove = useDeleteXRayGroup(instance)
  const isDefault = isDefaultGroup(group)
  // The Default group matches every trace, so its traces are all of them.
  const viewTraces = () =>
    navigate({ to: "/xray/traces", search: isDefault ? {} : { group: group.name } })

  return (
    <TableRow>
      <TableCell className="font-medium">{group.name}</TableCell>
      <TableCell className="max-w-80">
        {group.filterExpression ? (
          <span className="block truncate font-mono text-xs" title={group.filterExpression}>
            {group.filterExpression}
          </span>
        ) : (
          <span className="text-muted-foreground">(every trace)</span>
        )}
      </TableCell>
      <TableCell>
        <OnOff on={group.insights} />
      </TableCell>
      <TableCell>
        <OnOff on={group.notifications} />
      </TableCell>
      <TableCell className="max-w-64">
        {group.arn ? (
          <span className="flex items-center gap-1">
            <span className="truncate font-mono text-xs text-muted-foreground">{group.arn}</span>
            <CopyButton text={group.arn} what="group ARN" />
          </span>
        ) : (
          "—"
        )}
      </TableCell>
      <TableCell>
        <span className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`View traces of group ${group.name}`}
            title="View its traces"
            onClick={viewTraces}
          >
            <RouteIcon />
          </Button>
          <EditGroupDialog instance={instance} group={group} />
          {!isDefault && <CreateGroupDialog instance={instance} from={group} />}
          {!isDefault && (
            <ConfirmDelete
              what={`group ${group.name}`}
              description="This can't be undone. Its traces stay; only the group goes."
              onConfirm={() => remove.mutateAsync(group.arn)}
            />
          )}
        </span>
      </TableCell>
    </TableRow>
  )
}

function OnOff({ on }: { on: boolean }) {
  if (on) return <Badge variant="secondary">On</Badge>
  return <span className="text-muted-foreground">Off</span>
}
