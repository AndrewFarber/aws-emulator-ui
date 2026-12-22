import type { LambdaFunction } from "@/api/lambda/client"
import { Badge } from "@/components/ui/badge"

/** What the table and the page show as a function's runtime: its ID, or "Image". */
export function runtimeLabel(fn: LambdaFunction): string {
  if (fn.packageType === "Image") return "Image"
  return fn.runtime || "—"
}

/**
 * A function's state as a badge: Active, Pending, Failed and so on, or
 * "Updating" while the last update is still in progress.
 */
export function FunctionStateBadge({ fn }: { fn: LambdaFunction }) {
  if (fn.lastUpdateStatus === "InProgress") {
    return <Badge variant="secondary">Updating</Badge>
  }
  if (fn.state === "Active") {
    return <Badge variant="outline">Active</Badge>
  }
  if (fn.state === "Failed" || fn.lastUpdateStatus === "Failed") {
    return <Badge variant="destructive">Failed</Badge>
  }
  return <Badge variant="secondary">{fn.state || "Unknown"}</Badge>
}
