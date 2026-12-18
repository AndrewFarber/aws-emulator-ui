import { useNavigate, useParams } from "@tanstack/react-router"

import { stackIsSettling, useStack } from "@/api/cloudformation/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage } from "@/lib/format"
import { ChangeSets } from "./change-sets"
import { CompletenessBanner } from "./completeness-banner"
import { DeleteStackButton } from "./delete-stack-button"
import { StackDrift } from "./drift"
import { claimsSuccess, StackStatusBadge } from "./labels"
import { StackOutputs, StackParameters } from "./outputs-parameters"
import { StackEvents } from "./stack-events"
import { StackResources } from "./stack-resources"
import { StackTemplateView } from "./stack-template"

/** The name in a stack's ID (arn:…:stack/<name>/<uuid>), or the address itself when it's a name. */
function nameOf(address: string): string {
  const parts = address.split("/")
  return address.startsWith("arn:") && parts.length >= 3 ? parts[1] : address
}

/** One stack: its events, resources, outputs, parameters, template, change sets and drift. */
export function StackPage() {
  const instance = useHealthyInstance()
  // A stack's name, or its ID for a deleted stack.
  const { stack } = useParams({ from: "/cloudformation/stacks/$stack" })
  const navigate = useNavigate()
  const toList = () => navigate({ to: "/cloudformation/stacks" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="stack-title">
      <PageBreadcrumb
        crumbs={[{ label: "CloudFormation", onOpen: toList }, { label: nameOf(stack) }]}
      />
      {instance ? (
        <StackView instance={instance} address={stack} onDeleted={toList} />
      ) : (
        <h1 id="stack-title" className="font-heading text-lg font-medium">
          {nameOf(stack)}
        </h1>
      )}
    </section>
  )
}

function StackView({
  instance,
  address,
  onDeleted,
}: {
  instance: string
  address: string
  onDeleted: () => void
}) {
  const details = useStack(instance, address)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open stack {nameOf(address)}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const stack = details.data
  const deleted = stack.status === "DELETE_COMPLETE"
  const settling = stackIsSettling(stack.status)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="stack-title" className="font-heading text-lg font-medium">
              {stack.name}
            </h1>
            <StackStatusBadge status={stack.status} />
          </div>
          {stack.statusReason && (
            <p className="text-sm text-muted-foreground">{stack.statusReason}</p>
          )}
          {stack.description && <p className="text-sm">{stack.description}</p>}
          <p className="truncate font-mono text-xs text-muted-foreground">{stack.id}</p>
        </div>
        {!deleted && <DeleteStackButton instance={instance} stack={stack} onDeleted={onDeleted} />}
      </div>
      {claimsSuccess(stack.status) && <CompletenessBanner instance={instance} stack={stack} />}
      <Tabs defaultValue="events">
        <TabsList aria-label="Stack views">
          <TabsTrigger value="events">Events</TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
          <TabsTrigger value="outputs">Outputs</TabsTrigger>
          <TabsTrigger value="parameters">Parameters</TabsTrigger>
          <TabsTrigger value="template">Template</TabsTrigger>
          {!deleted && <TabsTrigger value="change-sets">Change sets</TabsTrigger>}
          {!deleted && <TabsTrigger value="drift">Drift</TabsTrigger>}
        </TabsList>
        <TabsContent value="events" className="pt-3">
          <StackEvents instance={instance} stack={address} status={stack.status} />
        </TabsContent>
        <TabsContent value="resources" className="pt-3">
          <StackResources instance={instance} stack={address} status={stack.status} />
        </TabsContent>
        <TabsContent value="outputs" className="pt-3">
          <StackOutputs outputs={stack.outputs} />
        </TabsContent>
        <TabsContent value="parameters" className="pt-3">
          <StackParameters parameters={stack.parameters} />
        </TabsContent>
        <TabsContent value="template" className="pt-3">
          <StackTemplateView instance={instance} stack={address} />
        </TabsContent>
        {!deleted && (
          <TabsContent value="change-sets" className="pt-3">
            <ChangeSets instance={instance} stack={stack} settling={settling} />
          </TabsContent>
        )}
        {!deleted && (
          <TabsContent value="drift" className="pt-3">
            <StackDrift instance={instance} stack={stack} settling={settling} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
