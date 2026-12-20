import { useNavigate } from "@tanstack/react-router"
import { WorkflowIcon } from "lucide-react"

import { defaultEventBus } from "@/api/eventbridge/client"
import { useDeleteEventBus, useEventBuses } from "@/api/eventbridge/queries"
import { CallFailed } from "@/components/call-failed"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { ListSkeleton } from "@/components/list-skeleton"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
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
import { CreateBusDialog } from "./create-bus-dialog"

/** Every event bus of the instance: open one, create a custom one, delete one. */
export function BusesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openBus = (bus: string) => navigate({ to: "/eventbridge/$bus", params: { bus } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="buses-title">
      <PageBreadcrumb crumbs={[{ label: "EventBridge" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="buses-title" className="font-heading text-lg font-medium">
          Event buses
        </h1>
        {instance && <CreateBusDialog instance={instance} onCreated={openBus} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <BusTable instance={instance} onOpen={openBus} />}
    </section>
  )
}

function BusTable({ instance, onOpen }: { instance: string; onOpen: (bus: string) => void }) {
  const buses = useEventBuses(instance)
  const deleteBus = useDeleteEventBus(instance)

  if (buses.isPending) {
    return <ListSkeleton />
  }
  if (buses.isError) {
    return <CallFailed error={buses.error}>Couldn't list event buses</CallFailed>
  }
  if (buses.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <WorkflowIcon />
          </EmptyMedia>
          <EmptyTitle>No event buses</EmptyTitle>
          <EmptyDescription>
            Every account has a default bus, but this instance listed none.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>ARN</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {buses.data.map((b) => (
          <TableRow key={b.arn}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(b.name)}>
                {b.name}
              </Button>
            </TableCell>
            <TableCell className="text-muted-foreground">{b.description}</TableCell>
            <TableCell className="font-mono text-xs text-muted-foreground">{b.arn}</TableCell>
            <TableCell>
              {/* The default bus can't be deleted, so it isn't offered. */}
              {b.name !== defaultEventBus && (
                <ConfirmDelete
                  what={`event bus "${b.name}"`}
                  description="Delete its rules first: a bus that still has rules can't be deleted."
                  onConfirm={() => deleteBus.mutateAsync(b.name)}
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
