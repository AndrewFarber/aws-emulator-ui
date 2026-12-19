import { useNavigate, useParams } from "@tanstack/react-router"
import { Trash2Icon } from "lucide-react"

import type { LambdaFunctionDetails } from "@/api/lambda/client"
import { useDeleteFunction, useLambdaFunction } from "@/api/lambda/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage } from "@/lib/format"
import { LiveTail } from "../cloudwatchlogs/live-tail"
import { Configuration } from "./configuration"
import { FunctionStateBadge, runtimeLabel } from "./labels"
import { TestFunction } from "./test-function"
import { Triggers } from "./triggers"
import { VersionsAndAliases } from "./versions-aliases"

/** One function: test it, see and change its configuration and code, versions, aliases, triggers. */
export function FunctionPage() {
  const instance = useHealthyInstance()
  const { fn } = useParams({ from: "/lambda/$fn" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="function-title">
      <PageBreadcrumb
        crumbs={[{ label: "Lambda", onOpen: () => navigate({ to: "/lambda" }) }, { label: fn }]}
      />
      {instance ? (
        <FunctionView instance={instance} name={fn} onDeleted={() => navigate({ to: "/lambda" })} />
      ) : (
        <h1 id="function-title" className="font-heading text-lg font-medium">
          {fn}
        </h1>
      )}
    </section>
  )
}

function FunctionView({
  instance,
  name,
  onDeleted,
}: {
  instance: string
  name: string
  onDeleted: () => void
}) {
  const details = useLambdaFunction(instance, name)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open function {name}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const fn = details.data

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="function-title" className="font-heading text-lg font-medium">
              {fn.name}
            </h1>
            <FunctionStateBadge fn={fn} />
            <span className="text-sm text-muted-foreground">{runtimeLabel(fn)}</span>
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{fn.arn}</p>
        </div>
        <DeleteFunctionButton instance={instance} fn={fn} onDeleted={onDeleted} />
      </div>
      <Tabs defaultValue="test">
        <TabsList aria-label="Function views">
          <TabsTrigger value="test">Test</TabsTrigger>
          <TabsTrigger value="logs">Logs</TabsTrigger>
          <TabsTrigger value="configuration">Configuration</TabsTrigger>
          <TabsTrigger value="versions">Versions and aliases</TabsTrigger>
          <TabsTrigger value="triggers">Triggers</TabsTrigger>
        </TabsList>
        <TabsContent value="test" className="pt-3">
          <TestFunction instance={instance} fn={fn} />
        </TabsContent>
        <TabsContent value="logs" className="pt-3">
          {/* Every invocation's lines as they arrive, however it was invoked. */}
          <LiveTail instance={instance} group={fn.logGroup} />
        </TabsContent>
        <TabsContent value="configuration" className="pt-3">
          <Configuration instance={instance} fn={fn} />
        </TabsContent>
        <TabsContent value="versions" className="pt-3">
          <VersionsAndAliases instance={instance} name={fn.name} />
        </TabsContent>
        <TabsContent value="triggers" className="pt-3">
          <Triggers instance={instance} fn={fn} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** Deletes the function, then goes back to the list. */
function DeleteFunctionButton({
  instance,
  fn,
  onDeleted,
}: {
  instance: string
  fn: LambdaFunctionDetails
  onDeleted: () => void
}) {
  const deleteFunction = useDeleteFunction(instance)
  const what = `function "${fn.name}"`
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Delete ${what}?`}
      description="Its versions and aliases are deleted with it. This can't be undone."
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes ${what}`}
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={async () => {
        await deleteFunction.mutateAsync(fn.name)
        onDeleted()
      }}
    >
      <Trash2Icon data-icon="inline-start" />
      Delete
    </ConfirmButton>
  )
}
