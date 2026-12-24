import { useNavigate } from "@tanstack/react-router"
import { useConsumers, useTriggers } from "@/api/kinesis/queries"
import type { RegionParams } from "@/api/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"

/**
 * What reads the stream: Lambda functions through event source mappings
 * (the usual consumer, which the CDK's KinesisEventSource makes), and
 * enhanced fan-out consumers.
 */
export function ConsumersTab({ where, arn }: { where: RegionParams; arn: string }) {
  const triggers = useTriggers(where, arn)
  const consumers = useConsumers(where, arn)
  const navigate = useNavigate()
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="triggers-title" className="flex flex-col gap-2">
        <h2 id="triggers-title" className="font-medium">
          Lambda functions
        </h2>
        {triggers.isPending && <Skeleton className="h-10" />}
        {triggers.isError && <FieldError>{errorMessage(triggers.error)}</FieldError>}
        {triggers.data?.length === 0 && (
          <p className="text-sm text-muted-foreground">No event source mapping reads it.</p>
        )}
        <ul className="flex flex-col gap-1 text-sm">
          {triggers.data?.map((t) => (
            <li key={t.uuid} className="flex flex-wrap items-center gap-2">
              <Button
                variant="link"
                className="h-auto px-0"
                onClick={() => navigate({ to: "/lambda/$fn", params: { fn: t.functionName } })}
              >
                {t.functionName}
              </Button>
              <Badge variant="outline">{t.state}</Badge>
              <span className="text-muted-foreground">
                {t.startingPosition && `from ${t.startingPosition}`}
                {t.batchSize !== undefined && `, ${t.batchSize} records a batch`}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="consumers-title" className="flex flex-col gap-2">
        <h2 id="consumers-title" className="font-medium">
          Enhanced fan-out consumers
        </h2>
        {consumers.isPending && <Skeleton className="h-10" />}
        {consumers.isError && <FieldError>{errorMessage(consumers.error)}</FieldError>}
        {consumers.data?.length === 0 && (
          <p className="text-sm text-muted-foreground">None registered.</p>
        )}
        <ul className="flex flex-col gap-1 text-sm">
          {consumers.data?.map((c) => (
            <li key={c.arn} className="flex items-center gap-2">
              <span className="font-mono text-xs">{c.name}</span>
              <Badge variant="outline">{c.status}</Badge>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
