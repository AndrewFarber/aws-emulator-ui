import { Badge } from "@/components/ui/badge"

/** A task's or container's last status: running stands out, stopped stays quiet. */
export function TaskStatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant={status === "RUNNING" ? "default" : status === "STOPPED" ? "secondary" : "outline"}
    >
      {status}
    </Badge>
  )
}
