import { useNavigate } from "@tanstack/react-router"
import { RouteIcon } from "lucide-react"
import { useState } from "react"

import { useDeleteStateMachine, useStateMachines } from "@/api/stepfunctions/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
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
import { CreateStateMachineDialog } from "./create-state-machine-dialog"

export function StateMachinesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const open = (machine: string) =>
    navigate({ to: "/stepfunctions/state-machines/$machine", params: { machine } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="machines-title">
      <PageBreadcrumb crumbs={[{ label: "Step Functions" }, { label: "State machines" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="machines-title" className="font-heading text-lg font-medium">
          State machines
        </h1>
        {instance && <CreateStateMachineDialog instance={instance} onCreated={open} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <MachineList instance={instance} onOpen={open} />}
    </section>
  )
}

function MachineList({ instance, onOpen }: { instance: string; onOpen: (name: string) => void }) {
  const machines = useStateMachines(instance)
  const remove = useDeleteStateMachine(instance)
  const [filter, setFilter] = useState("")

  if (machines.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (machines.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list state machines</AlertTitle>
        <AlertDescription>{errorMessage(machines.error)}</AlertDescription>
      </Alert>
    )
  }
  if (machines.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <RouteIcon />
          </EmptyMedia>
          <EmptyTitle>No state machines yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const needle = filter.trim().toLowerCase()
  const shown = machines.data.filter((m) => m.name.toLowerCase().includes(needle))
  return (
    <div className="flex flex-col gap-3">
      <Input
        aria-label="Filter state machines"
        placeholder="Filter by name"
        className="sm:max-w-xs"
        value={filter}
        onValueChange={(value) => setFilter(value)}
      />
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No state machine&apos;s name contains “{filter}”.
        </p>
      ) : (
        <Table aria-label="State machines">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((m) => (
              <TableRow key={m.arn}>
                <TableCell>
                  <Button variant="link" className="h-auto px-0" onClick={() => onOpen(m.name)}>
                    {m.name}
                  </Button>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{m.type === "EXPRESS" ? "Express" : "Standard"}</Badge>
                </TableCell>
                <TableCell className="text-sm">{m.created ? formatDate(m.created) : "—"}</TableCell>
                <TableCell>
                  <ConfirmDelete
                    what={`state machine "${m.name}"`}
                    description="Running executions are stopped; its executions' history goes with it."
                    onConfirm={() => remove.mutateAsync(m.arn)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
