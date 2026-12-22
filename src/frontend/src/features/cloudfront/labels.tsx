import { Badge } from "@/components/ui/badge"

/** A distribution's status: InProgress while a change propagates, then Deployed. */
export function DistributionStatusBadge({ status }: { status: string }) {
  const deployed = status === "Deployed"
  return <Badge variant={deployed ? "secondary" : "outline"}>{status}</Badge>
}

/** Whether a distribution serves viewers. */
export function DistributionEnabledBadge({ enabled }: { enabled: boolean }) {
  return <Badge variant={enabled ? "default" : "outline"}>{enabled ? "Enabled" : "Disabled"}</Badge>
}
