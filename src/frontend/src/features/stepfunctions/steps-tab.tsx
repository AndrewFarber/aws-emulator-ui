import { useState } from "react"

import { durationLabel, millisBetween, prettyJson, type Step } from "@/api/stepfunctions/history"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { StepStatusBadge } from "./status"

/**
 * The states an execution went through, in order, with when each started
 * (after the execution did) and how long it took; a step opens below with
 * its input, output and errors.
 */
export function StepsTab({ steps, started }: { steps: Step[]; started: string | undefined }) {
  const [openId, setOpenId] = useState<number>()
  const open = steps.find((s) => s.id === openId) ?? steps.find((s) => s.status === "failed")
  if (steps.length === 0) {
    return <p className="text-sm text-muted-foreground">No state entered yet.</p>
  }
  return (
    <div className="flex flex-col gap-4">
      <Table aria-label="Steps">
        <TableHeader>
          <TableRow>
            <TableHead>State</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Started after</TableHead>
            <TableHead className="text-right">Duration</TableHead>
            <TableHead className="text-right">Attempts</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {steps.map((step) => {
            const after = millisBetween(started, step.enteredAt)
            const took = millisBetween(step.enteredAt, step.exitedAt)
            return (
              <TableRow key={step.id} data-state={open?.id === step.id ? "selected" : undefined}>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto px-0"
                    aria-label={`Open step ${step.name}`}
                    onClick={() => setOpenId(step.id)}
                  >
                    {step.name}
                  </Button>
                </TableCell>
                <TableCell className="text-sm">{step.type}</TableCell>
                <TableCell>
                  <StepStatusBadge status={step.status} />
                </TableCell>
                <TableCell className="text-right text-sm tabular-nums">
                  {after === undefined ? "—" : durationLabel(after)}
                </TableCell>
                <TableCell className="text-right text-sm tabular-nums">
                  {took === undefined ? "—" : durationLabel(took)}
                </TableCell>
                <TableCell className="text-right text-sm tabular-nums">
                  {step.type === "Task" ? step.attempts : ""}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      {open && <StepDetails step={open} />}
    </div>
  )
}

function StepDetails({ step }: { step: Step }) {
  return (
    <section aria-label={`Step ${step.name}`} className="flex flex-col gap-3 rounded-lg border p-3">
      <h2 className="font-medium">{step.name}</h2>
      {step.errors.map((e, i) => (
        <p
          // biome-ignore lint/suspicious/noArrayIndexKey: an attempt's errors have no identity but their order
          key={i}
          className="text-sm text-destructive"
        >
          Attempt {i + 1}: {e.error}
          {e.cause && <span className="font-mono text-xs break-all">: {e.cause}</span>}
        </p>
      ))}
      <div className="grid gap-4 lg:grid-cols-2">
        <Json title="Input" text={step.input} />
        <Json title="Output" text={step.output} />
      </div>
    </section>
  )
}

function Json({ title, text }: { title: string; text?: string }) {
  const pretty = prettyJson(text)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center gap-1">
        <h3 className="text-sm text-muted-foreground">{title}</h3>
        {text !== undefined && (
          <CopyButton text={pretty} what={`the step's ${title.toLowerCase()}`} />
        )}
      </div>
      {text === undefined ? (
        <p className="text-sm text-muted-foreground">None.</p>
      ) : (
        <pre className="max-h-72 overflow-auto rounded-md bg-muted p-2 font-mono text-xs">
          {pretty}
        </pre>
      )}
    </div>
  )
}
