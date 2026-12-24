import { useState } from "react"
import type { Step } from "@/api/stepfunctions/history"
import { inputProblem } from "@/api/stepfunctions/map"
import { useSendTaskResult } from "@/api/stepfunctions/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * A Task waiting for a callback (.waitForTaskToken): its token, found in the
 * parameters it sent, and the answers a worker would give: SendTaskSuccess
 * with an output, or SendTaskFailure with an error.
 */
export function CallbackCard({ where, step }: { where: RegionParams; step: Step }) {
  const [token, setToken] = useState(step.waitingToken ?? "")
  const [output, setOutput] = useState("{}")
  const [error, setError] = useState("Rejected")
  const [cause, setCause] = useState("")
  const send = useSendTaskResult(where)
  const problem = inputProblem(output)

  async function answer(success: boolean) {
    try {
      await send.mutateAsync(
        success ? { token, success, output } : { token, success, error, cause },
      )
    } catch {
      return // shown below
    }
    toast.success(success ? `Sent success to ${step.name}` : `Sent failure to ${step.name}`)
  }

  return (
    <section
      aria-label={`${step.name} waits for a callback`}
      className="flex flex-col gap-3 rounded-lg border border-amber-500/50 p-3"
    >
      <h2 className="font-medium">{step.name} is waiting for a callback</h2>
      <Field>
        <FieldLabel htmlFor={`token-${step.id}`}>Task token</FieldLabel>
        <Input
          id={`token-${step.id}`}
          spellCheck={false}
          className="font-mono text-xs"
          value={token}
          onValueChange={(value) => setToken(value)}
        />
        <FieldDescription>
          {step.waitingToken
            ? "From the parameters the task sent."
            : "Not found in the parameters the task sent: paste it from where it went."}
        </FieldDescription>
      </Field>
      <div className="grid gap-4 lg:grid-cols-2">
        <Field data-invalid={problem ? true : undefined}>
          <FieldLabel htmlFor={`output-${step.id}`}>Output</FieldLabel>
          <Textarea
            id={`output-${step.id}`}
            spellCheck={false}
            className="min-h-20 font-mono text-xs"
            value={output}
            onChange={(e) => setOutput(e.target.value)}
          />
          {problem && <FieldError>{problem}</FieldError>}
          <Button
            className="self-start"
            disabled={token === "" || problem !== undefined || send.isPending}
            onClick={() => answer(true)}
          >
            Send success
          </Button>
        </Field>
        <div className="flex flex-col gap-2">
          <Field>
            <FieldLabel htmlFor={`error-${step.id}`}>Error</FieldLabel>
            <Input
              id={`error-${step.id}`}
              spellCheck={false}
              value={error}
              onValueChange={(value) => setError(value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`cause-${step.id}`}>Cause</FieldLabel>
            <Input
              id={`cause-${step.id}`}
              value={cause}
              onValueChange={(value) => setCause(value)}
            />
          </Field>
          <Button
            variant="outline"
            className="self-start"
            disabled={token === "" || send.isPending}
            onClick={() => answer(false)}
          >
            Send failure
          </Button>
        </div>
      </div>
      {send.isError && <FieldError>{errorMessage(send.error)}</FieldError>}
    </section>
  )
}
