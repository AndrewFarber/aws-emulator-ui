import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { RotateCcwIcon, SquareIcon } from "lucide-react"

import {
  durationLabel,
  executionSteps,
  millisBetween,
  prettyJson,
} from "@/api/stepfunctions/history"
import {
  type Execution,
  executionArn,
  executionEnded,
  redrivable,
  type StateMachine,
} from "@/api/stepfunctions/map"
import {
  useExecution,
  useHistory,
  useRedriveExecution,
  useStopExecution,
} from "@/api/stepfunctions/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage, formatDate } from "@/lib/format"
import { CallbackCard } from "./callback-card"
import { EventsTab } from "./events-tab"
import { StartExecutionDialog } from "./start-execution-dialog"
import { Found } from "./state-machine-page"
import { ExecutionStatusBadge } from "./status"
import { StepsTab } from "./steps-tab"
import { type ExecutionTab, executionTabs, isTab } from "./tabs"

const route = "/stepfunctions/state-machines/$machine/executions/$execution"

/**
 * One execution, followed while it runs: its status and actions, a task
 * waiting on a callback, then tabs for its steps, input and output, and events.
 */
export function ExecutionPage() {
  const instance = useHealthyInstance()
  const { machine, execution } = useParams({ from: route })
  const tab = useSearch({ from: route, select: (s) => s.tab ?? "steps" })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/stepfunctions/state-machines" })
  const openMachine = () =>
    navigate({ to: "/stepfunctions/state-machines/$machine", params: { machine } })
  const openExecution = (name: string) =>
    navigate({ to: route, params: { machine, execution: name } })
  const show = (next: ExecutionTab) =>
    navigate({
      to: route,
      params: { machine, execution },
      search: next === "steps" ? {} : { tab: next },
      replace: true,
    })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="execution-title">
      <PageBreadcrumb
        crumbs={[
          { label: "Step Functions" },
          { label: "State machines", onOpen: openList },
          { label: machine, onOpen: openMachine },
          { label: execution },
        ]}
      />
      {instance ? (
        <Found instance={instance} name={machine}>
          {(m) => (
            <ExecutionView
              instance={instance}
              machine={m}
              name={execution}
              tab={tab}
              onTab={show}
              onOpenExecution={openExecution}
            />
          )}
        </Found>
      ) : (
        <h1 id="execution-title" className="font-heading text-lg font-medium">
          {execution}
        </h1>
      )}
    </section>
  )
}

function ExecutionView({
  instance,
  machine,
  name,
  tab,
  onTab,
  onOpenExecution,
}: {
  instance: string
  machine: StateMachine
  name: string
  tab: ExecutionTab
  onTab: (tab: ExecutionTab) => void
  onOpenExecution: (name: string) => void
}) {
  const arn = executionArn(machine.arn, name)
  const described = useExecution(instance, arn)
  const running = described.data ? !executionEnded(described.data.status) : true
  const history = useHistory(instance, arn, running)

  if (described.isPending) return <Skeleton className="h-32" />
  if (described.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t open execution {name}</AlertTitle>
        <AlertDescription>{errorMessage(described.error)}</AlertDescription>
      </Alert>
    )
  }
  const execution = described.data
  const steps = history.data ? executionSteps(history.data, machine.definition) : undefined
  const waiting = steps?.filter((s) => s.waiting) ?? []
  return (
    <div className="flex flex-col gap-4">
      <Header
        instance={instance}
        machine={machine}
        execution={execution}
        onOpenExecution={onOpenExecution}
      />
      {execution.error && (
        <Alert variant="destructive">
          <AlertTitle>{execution.error}</AlertTitle>
          {execution.cause && (
            <AlertDescription className="font-mono text-xs break-all">
              {execution.cause}
            </AlertDescription>
          )}
        </Alert>
      )}
      {waiting.map((step) => (
        <CallbackCard key={step.id} instance={instance} step={step} />
      ))}
      <Tabs value={tab} onValueChange={(next) => isTab(executionTabs, next) && onTab(next)}>
        <TabsList aria-label="Execution tabs">
          {executionTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="steps" className="pt-3">
          {history.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn&apos;t read the history</AlertTitle>
              <AlertDescription>{errorMessage(history.error)}</AlertDescription>
            </Alert>
          ) : steps ? (
            <StepsTab steps={steps} started={execution.started} />
          ) : (
            <Skeleton className="h-32" />
          )}
        </TabsContent>
        <TabsContent value="input" className="pt-3">
          <div className="grid gap-4 lg:grid-cols-2">
            <JsonBlock title="Input" text={execution.input} />
            <JsonBlock
              title="Output"
              text={execution.output}
              empty={running ? "Not yet: it's running." : "None: it didn't succeed."}
            />
          </div>
        </TabsContent>
        <TabsContent value="events" className="pt-3">
          <EventsTab events={history.data} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Header({
  instance,
  machine,
  execution,
  onOpenExecution,
}: {
  instance: string
  machine: StateMachine
  execution: Execution
  onOpenExecution: (name: string) => void
}) {
  const stop = useStopExecution(instance)
  const redrive = useRedriveExecution(instance)
  const ended = executionEnded(execution.status)
  const ms = millisBetween(
    execution.started,
    execution.stopped ?? (ended ? undefined : new Date().toISOString()),
  )
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="execution-title" className="font-mono text-lg font-medium">
            {execution.name}
          </h1>
          <ExecutionStatusBadge status={execution.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          {execution.started && `Started ${formatDate(execution.started)}`}
          {ms !== undefined && ` · ${ended ? "took" : "running for"} ${durationLabel(ms)}`}
          {execution.redriveCount > 0 && ` · redriven ${execution.redriveCount}×`}
        </p>
        <div className="flex min-w-0 items-center gap-1">
          <p className="truncate font-mono text-xs text-muted-foreground">{execution.arn}</p>
          <CopyButton text={execution.arn} what="execution ARN" />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <StartExecutionDialog
          instance={instance}
          machine={machine}
          initialInput={execution.input ?? "{}"}
          label="Start again"
          onStarted={onOpenExecution}
        />
        {!ended && (
          <ConfirmButton
            trigger={<Button variant="outline" />}
            title={`Stop execution ${execution.name}?`}
            description="It ends ABORTED where it is; a task it started may still finish."
            confirmLabel="Stop"
            agentConfirm={`Stops execution ${execution.name}`}
            done={`Stopped ${execution.name}`}
            failed={`Couldn't stop ${execution.name}`}
            onConfirm={() => stop.mutateAsync(execution.arn)}
          >
            <SquareIcon data-icon="inline-start" />
            Stop
          </ConfirmButton>
        )}
        {redrivable(execution) && (
          <Button
            variant="outline"
            disabled={redrive.isPending}
            onClick={() => redrive.mutate(execution.arn)}
          >
            <RotateCcwIcon data-icon="inline-start" />
            Redrive
          </Button>
        )}
      </div>
      {redrive.isError && (
        <p className="w-full text-sm text-destructive">{errorMessage(redrive.error)}</p>
      )}
    </div>
  )
}

function JsonBlock({ title, text, empty }: { title: string; text?: string; empty?: string }) {
  const pretty = prettyJson(text)
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center gap-1">
        <h2 className="text-sm font-medium">{title}</h2>
        {text !== undefined && <CopyButton text={pretty} what={title.toLowerCase()} />}
      </div>
      {text === undefined ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <pre className="max-h-96 overflow-auto rounded-lg border p-3 font-mono text-xs">
          {pretty}
        </pre>
      )}
    </section>
  )
}
