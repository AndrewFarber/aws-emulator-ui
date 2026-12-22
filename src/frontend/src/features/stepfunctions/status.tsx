import type { StepStatus } from "@/api/stepfunctions/history"
import { Badge } from "@/components/ui/badge"

/** An execution's status: failures stand out, success stays quiet. */
export function ExecutionStatusBadge({ status }: { status: string }) {
  const failed = status === "FAILED" || status === "TIMED_OUT" || status === "ABORTED"
  return (
    <Badge variant={failed ? "destructive" : status === "SUCCEEDED" ? "secondary" : "outline"}>
      {status}
    </Badge>
  )
}

const stepLabels: Record<StepStatus, string> = {
  running: "Running",
  succeeded: "Succeeded",
  caught: "Caught error",
  failed: "Failed",
  aborted: "Stopped",
}

/** A step's status, as AWS's console words it. */
export function StepStatusBadge({ status }: { status: StepStatus }) {
  const failed = status === "failed" || status === "aborted"
  return (
    <Badge variant={failed ? "destructive" : status === "succeeded" ? "secondary" : "outline"}>
      {stepLabels[status]}
    </Badge>
  )
}
