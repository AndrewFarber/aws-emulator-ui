import { Badge } from "@/components/ui/badge"

/** An alarm's state: ALARM stands out, OK is plain, INSUFFICIENT_DATA is muted. */
export function AlarmStateBadge({ state }: { state: string }) {
  if (state === "ALARM") {
    return <Badge variant="destructive">ALARM</Badge>
  }
  if (state === "OK") {
    return <Badge variant="outline">OK</Badge>
  }
  if (state === "INSUFFICIENT_DATA") {
    return <Badge variant="secondary">Insufficient data</Badge>
  }
  return <Badge variant="secondary">{state}</Badge>
}
