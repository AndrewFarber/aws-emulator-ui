import { PlayIcon } from "lucide-react"
import { useState } from "react"

import { EngineError } from "@/api/client"
import { useCallOperation, useShapes } from "@/api/queries"
import type { OperationDescription, CallResult as Result } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { JsonField, type Shapes, StructureField } from "@/components/shape-field"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage } from "@/lib/format"

/** Operations that remove things ask first, as the engine's call says to. */
const destructive = /^(Delete|Remove|Terminate|Purge)/

type Props = {
  instance: string
  service: string
  operation: OperationDescription
  /** Runs after each call that succeeds, so a page can show what changed. */
  onCalled?: () => void
}

/**
 * Calls an operation with input built from its shape, or typed as JSON, and
 * shows its output. Keyed by operation, so each starts with empty input.
 */
export function CallPanel({ instance, service, operation, onCalled }: Props) {
  const ids = operation.input ? [operation.input] : []
  const shapes = useShapes(instance, service, ids)
  const call = useCallOperation(instance, service)
  const [input, setInput] = useState<unknown>({})
  // Bumped when the form changes, so the JSON tab re-reads the input.
  const [revision, setRevision] = useState(0)

  const send = async () => {
    await call.mutateAsync({ operation: operation.name, input })
    onCalled?.()
  }
  const editInForm = (next: unknown) => {
    setInput(next ?? {})
    setRevision((r) => r + 1)
  }

  return (
    <div className="flex flex-col gap-4">
      {operation.input === undefined ? (
        <p className="text-sm text-muted-foreground">This operation takes no input.</p>
      ) : shapes.isPending ? (
        <Skeleton className="h-32" />
      ) : shapes.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't read the input's shape</AlertTitle>
          <AlertDescription>{errorMessage(shapes.error)}</AlertDescription>
        </Alert>
      ) : (
        <Tabs defaultValue="form">
          <TabsList aria-label="Input">
            <TabsTrigger value="form">Form</TabsTrigger>
            <TabsTrigger value="json">JSON</TabsTrigger>
          </TabsList>
          <TabsContent value="form" className="pt-3">
            <StructureField
              shapes={new Map(shapes.data.map((s) => [s.id, s])) as Shapes}
              shape={shapes.data[0]}
              shapeId={shapes.data[0].id}
              label={operation.name}
              value={input}
              onChange={editInForm}
              depth={0}
            />
          </TabsContent>
          <TabsContent value="json" className="pt-3">
            <JsonField
              key={revision}
              label={`${operation.name} input as JSON`}
              value={input}
              onChange={(next) => setInput(next ?? {})}
            />
          </TabsContent>
        </Tabs>
      )}

      <div>
        {destructive.test(operation.name) ? (
          <ConfirmButton
            trigger={<Button variant="destructive" disabled={call.isPending} />}
            title={`Call ${operation.name}?`}
            description={`This sends ${operation.name} to ${instance}, which may delete data there.`}
            confirmLabel={`Call ${operation.name}`}
            agentConfirm={`Calls ${service} ${operation.name} on ${instance}`}
            done={`${operation.name} answered`}
            failed={`${operation.name} failed`}
            onConfirm={send}
          >
            <PlayIcon data-icon="inline-start" />
            Call {operation.name}
          </ConfirmButton>
        ) : (
          <Button disabled={call.isPending} onClick={() => void send().catch(() => undefined)}>
            <PlayIcon data-icon="inline-start" />
            Call {operation.name}
          </Button>
        )}
      </div>

      {call.isError && <CallError error={call.error} />}
      {call.isSuccess && <CallResult result={call.data} />}
    </div>
  )
}

function CallError({ error }: { error: unknown }) {
  const kind = error instanceof EngineError ? error.kind : undefined
  const code = error instanceof EngineError ? error.code : undefined
  const title =
    kind === "unsupported"
      ? "The instance doesn't implement this (501)"
      : [kind, code].filter(Boolean).join(" · ") || "The call failed"
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{errorMessage(error)}</AlertDescription>
    </Alert>
  )
}

function CallResult({ result }: { result: Result }) {
  return (
    <section aria-label="Output" className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        Answered in {result.durationMs} ms
        {result.requestId && ` · request ${result.requestId}`}
      </p>
      <pre className="max-h-96 overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs">
        {JSON.stringify(result.output, null, 2)}
      </pre>
    </section>
  )
}
