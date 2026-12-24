import { PlayIcon } from "lucide-react"
import { useState } from "react"
import { prettyJson } from "@/api/stepfunctions/history"
import { inputProblem, type StateMachine } from "@/api/stepfunctions/map"
import { useStartExecution, useStartSyncExecution } from "@/api/stepfunctions/queries"
import type { RegionParams } from "@/api/types"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { arnName } from "@/lib/arn"
import { errorMessage } from "@/lib/format"

/**
 * Starts an execution with a JSON input. A Standard one opens on its page; an
 * Express one runs synchronously (StartSyncExecution) and shows its result
 * here, since AWS keeps no history of it.
 */
export function StartExecutionDialog({
  where,
  machine,
  initialInput = "{}",
  label = "Start execution",
  onStarted,
}: {
  where: RegionParams
  machine: StateMachine
  initialInput?: string
  label?: string
  onStarted: (execution: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [input, setInput] = useState(prettyJson(initialInput))
  const start = useStartExecution(where, machine.arn)
  const sync = useStartSyncExecution(where, machine.arn)
  const express = machine.type === "EXPRESS"
  const problem = inputProblem(input)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setInput(prettyJson(initialInput))
      start.reset()
      sync.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (express) {
      sync.mutate(input)
      return
    }
    let arn: string
    try {
      arn = await start.mutateAsync({ input, name: name.trim() || undefined })
    } catch {
      return // shown under the form
    }
    const started = arnName(arn)
    toast.success(`Started execution ${started}`)
    onOpenChange(false)
    onStarted(started)
  }

  const failed = start.error ?? sync.error
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlayIcon data-icon="inline-start" />
        {label}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>
              {express
                ? `Runs ${machine.name} and waits for its result.`
                : `Starts ${machine.name}; its page follows it as it runs.`}
            </DialogDescription>
          </DialogHeader>
          {!express && (
            <Field>
              <FieldLabel htmlFor="execution-name">Name</FieldLabel>
              <Input
                id="execution-name"
                autoComplete="off"
                spellCheck={false}
                placeholder="A new ID, when empty"
                value={name}
                onValueChange={(value) => setName(value)}
              />
              <FieldDescription>
                Unique among this state machine&apos;s executions.
              </FieldDescription>
            </Field>
          )}
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="execution-input">Input</FieldLabel>
            <Textarea
              id="execution-input"
              autoFocus
              spellCheck={false}
              className="min-h-40 font-mono text-xs"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            {problem && <FieldError>{problem}</FieldError>}
          </Field>
          {failed && <FieldError>{errorMessage(failed)}</FieldError>}
          {sync.data && (
            <Alert variant={sync.data.status === "SUCCEEDED" ? "default" : "destructive"}>
              <AlertTitle className="flex items-center gap-2">
                Result <Badge variant="outline">{sync.data.status}</Badge>
              </AlertTitle>
              <AlertDescription>
                {sync.data.error && (
                  <p>
                    {sync.data.error}
                    {sync.data.cause && `: ${sync.data.cause}`}
                  </p>
                )}
                {sync.data.output !== undefined && (
                  <pre className="max-h-60 overflow-auto font-mono text-xs whitespace-pre-wrap">
                    {prettyJson(sync.data.output)}
                  </pre>
                )}
              </AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="submit"
              disabled={problem !== undefined || start.isPending || sync.isPending}
            >
              {start.isPending || sync.isPending ? "Running…" : express ? "Run" : "Start"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
