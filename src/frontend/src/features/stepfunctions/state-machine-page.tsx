import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { Trash2Icon } from "lucide-react"

import type { StateMachine } from "@/api/stepfunctions/map"
import {
  useDeleteStateMachine,
  useStateMachine,
  useStateMachines,
} from "@/api/stepfunctions/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage } from "@/lib/format"
import { DefinitionTab } from "./definition-tab"
import { ExecutionsTab } from "./executions-tab"
import { StartExecutionDialog } from "./start-execution-dialog"
import { isTab, type MachineTab, machineTabs } from "./tabs"
import { TagsTab } from "./tags-tab"

/** One state machine: its type and role above tabs for executions, definition and tags. */
export function StateMachinePage() {
  const instance = useHealthyInstance()
  const { machine } = useParams({ from: "/stepfunctions/state-machines/$machine" })
  const tab = useSearch({
    from: "/stepfunctions/state-machines/$machine",
    select: (s) => s.tab ?? "executions",
  })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/stepfunctions/state-machines" })
  const show = (next: MachineTab) =>
    navigate({
      to: "/stepfunctions/state-machines/$machine",
      params: { machine },
      search: next === "executions" ? {} : { tab: next },
      replace: true,
    })
  const openExecution = (execution: string) =>
    navigate({
      to: "/stepfunctions/state-machines/$machine/executions/$execution",
      params: { machine, execution },
    })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="machine-title">
      <PageBreadcrumb
        crumbs={[
          { label: "Step Functions" },
          { label: "State machines", onOpen: openList },
          { label: machine },
        ]}
      />
      {instance ? (
        <Found instance={instance} name={machine}>
          {(m) => (
            <MachineView
              instance={instance}
              machine={m}
              tab={tab}
              onTab={show}
              onOpenExecution={openExecution}
              onDeleted={openList}
            />
          )}
        </Found>
      ) : (
        <h1 id="machine-title" className="font-heading text-lg font-medium">
          {machine}
        </h1>
      )}
    </section>
  )
}

/** A state machine by its name: its ARN from the list, then its description. */
export function Found({
  instance,
  name,
  children,
}: {
  instance: string
  name: string
  children: (machine: StateMachine) => React.ReactNode
}) {
  const machines = useStateMachines(instance)
  const arn = machines.data?.find((m) => m.name === name)?.arn
  const described = useStateMachine(instance, arn)
  if (machines.isPending || (arn && described.isPending)) return <Skeleton className="h-32" />
  const error = machines.error ?? described.error
  if (error || !arn || !described.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t open state machine {name}</AlertTitle>
        <AlertDescription>
          {error ? errorMessage(error) : "There's no state machine of this name."}
        </AlertDescription>
      </Alert>
    )
  }
  return children(described.data)
}

function MachineView({
  instance,
  machine,
  tab,
  onTab,
  onOpenExecution,
  onDeleted,
}: {
  instance: string
  machine: StateMachine
  tab: MachineTab
  onTab: (tab: MachineTab) => void
  onOpenExecution: (name: string) => void
  onDeleted: () => void
}) {
  const remove = useDeleteStateMachine(instance)
  const express = machine.type === "EXPRESS"
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="machine-title" className="font-heading text-lg font-medium">
              {machine.name}
            </h1>
            <Badge variant="secondary">{express ? "Express" : "Standard"}</Badge>
            {machine.status !== "ACTIVE" && <Badge variant="outline">{machine.status}</Badge>}
          </div>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{machine.arn}</p>
            <CopyButton text={machine.arn} what="state machine ARN" />
          </div>
          <p className="text-sm text-muted-foreground">
            Runs as <span className="font-mono text-xs">{machine.roleArn}</span> · logging{" "}
            {machine.loggingLevel.toLowerCase()} · tracing {machine.tracing ? "on" : "off"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <StartExecutionDialog instance={instance} machine={machine} onStarted={onOpenExecution} />
          <ConfirmButton
            trigger={<Button variant="destructive" />}
            title={`Delete state machine ${machine.name}?`}
            description="Running executions are stopped; its executions' history goes with it."
            confirmLabel="Delete"
            agentConfirm={`Permanently deletes state machine ${machine.name}`}
            done={`Deleted state machine ${machine.name}`}
            failed={`Couldn't delete state machine ${machine.name}`}
            onConfirm={async () => {
              await remove.mutateAsync(machine.arn)
              onDeleted()
            }}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete
          </ConfirmButton>
        </div>
      </div>
      <Tabs value={tab} onValueChange={(next) => isTab(machineTabs, next) && onTab(next)}>
        <TabsList aria-label="State machine tabs">
          {machineTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="executions" className="pt-3">
          <ExecutionsTab instance={instance} machine={machine} onOpen={onOpenExecution} />
        </TabsContent>
        <TabsContent value="definition" className="pt-3">
          <DefinitionTab instance={instance} machine={machine} />
        </TabsContent>
        <TabsContent value="tags" className="pt-3">
          <TagsTab instance={instance} name={machine.name} arn={machine.arn} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
