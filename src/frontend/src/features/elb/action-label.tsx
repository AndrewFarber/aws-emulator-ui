import type { Action, TargetGroup } from "@/api/elb/map"
import { healthSummary } from "@/api/elb/map"
import { useTargetHealth } from "@/api/elb/queries"
import type { RegionParams } from "@/api/types"
import { Badge } from "@/components/ui/badge"

/** What a rule does, in words; a forward names its groups with their targets' health. */
export function ActionLabel({
  where,
  action,
  groups,
}: {
  where: RegionParams
  action: Action
  groups: TargetGroup[]
}) {
  if (action.kind === "redirect")
    return (
      <span>
        redirect {action.status} to {action.to}
      </span>
    )
  if (action.kind === "fixed-response") {
    return (
      <span>
        fixed response {action.status}
        {action.body && <span className="font-mono text-xs"> “{action.body}”</span>}
      </span>
    )
  }
  if (action.kind === "other") return <span>{action.type}</span>
  return (
    <span className="flex flex-wrap items-center gap-2">
      forward to
      {action.groups.map((g) => (
        <ForwardTarget
          key={g.arn}
          where={where}
          name={groups.find((tg) => tg.arn === g.arn)?.name ?? g.arn.split("/").at(-2) ?? g.arn}
          arn={g.arn}
          weight={action.groups.length > 1 ? g.weight : undefined}
        />
      ))}
    </span>
  )
}

function ForwardTarget({
  where,
  name,
  arn,
  weight,
}: {
  where: RegionParams
  name: string
  arn: string
  weight?: number
}) {
  const health = useTargetHealth(where, arn)
  const unhealthy = health.data?.some((t) => t.state === "unhealthy")
  return (
    <span className="flex items-center gap-1">
      <span className="font-medium">{name}</span>
      {weight !== undefined && <span className="text-muted-foreground">(weight {weight})</span>}
      {health.data && (
        <Badge variant={unhealthy ? "destructive" : "outline"}>{healthSummary(health.data)}</Badge>
      )}
    </span>
  )
}
