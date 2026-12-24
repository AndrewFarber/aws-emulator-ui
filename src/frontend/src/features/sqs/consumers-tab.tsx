import { useNavigate } from "@tanstack/react-router"
import { useQueueSubscriptions, useQueueTriggers } from "@/api/sqs/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"

/**
 * Who reads the queue and who writes to it, from the other services: the
 * Lambda functions it triggers (event source mappings) and the SNS topics
 * subscribed to deliver to it. A service that can't be asked leaves a note,
 * never an error for the page.
 */
export function ConsumersTab({ where, arn }: { where: RegionParams; arn: string }) {
  return (
    <div className="flex flex-col gap-6">
      <Triggers where={where} arn={arn} />
      <Subscriptions where={where} arn={arn} />
    </div>
  )
}

function Triggers({ where, arn }: { where: RegionParams; arn: string }) {
  const navigate = useNavigate()
  const triggers = useQueueTriggers(where, arn)

  let body: React.ReactNode
  if (triggers.isPending) {
    body = <Skeleton className="h-12" />
  } else if (triggers.isError) {
    body = (
      <p className="text-sm text-muted-foreground">
        Couldn&apos;t ask Lambda: {errorMessage(triggers.error)}
      </p>
    )
  } else if (triggers.data.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        No Lambda function reads this queue. A function&apos;s Triggers tab adds one.
      </p>
    )
  } else {
    body = (
      <Table aria-label="Lambda triggers">
        <TableHeader>
          <TableRow>
            <TableHead>Function</TableHead>
            <TableHead>State</TableHead>
            <TableHead className="text-right">Batch size</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {triggers.data.map((t) => (
            <TableRow key={t.uuid}>
              <TableCell>
                <Button
                  variant="link"
                  className="h-auto px-0"
                  onClick={() => navigate({ to: "/lambda/$fn", params: { fn: t.functionName } })}
                >
                  {t.functionName}
                </Button>
              </TableCell>
              <TableCell>{t.state}</TableCell>
              <TableCell className="text-right tabular-nums">{t.batchSize}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="triggers-title" className="flex flex-col gap-2">
      <h2 id="triggers-title" className="font-heading font-medium">
        Lambda functions reading this queue
      </h2>
      {body}
    </section>
  )
}

function Subscriptions({ where, arn }: { where: RegionParams; arn: string }) {
  const navigate = useNavigate()
  const subscriptions = useQueueSubscriptions(where, arn)

  let body: React.ReactNode
  if (subscriptions.isPending) {
    body = <Skeleton className="h-12" />
  } else if (subscriptions.isError) {
    body = (
      <p className="text-sm text-muted-foreground">
        Couldn&apos;t ask SNS: {errorMessage(subscriptions.error)}
      </p>
    )
  } else if (subscriptions.data.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        No SNS topic delivers to this queue. A topic&apos;s Subscribe adds one.
      </p>
    )
  } else {
    body = (
      <Table aria-label="SNS subscriptions">
        <TableHeader>
          <TableRow>
            <TableHead>Topic</TableHead>
            <TableHead>Subscription</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {subscriptions.data.map((s) => (
            <TableRow key={s.arn}>
              <TableCell>
                <Button
                  variant="link"
                  className="h-auto px-0"
                  onClick={() =>
                    navigate({ to: "/sns/topics/$topic", params: { topic: s.topicName } })
                  }
                >
                  {s.topicName}
                </Button>
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">{s.arn}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="subscriptions-title" className="flex flex-col gap-2">
      <h2 id="subscriptions-title" className="font-heading font-medium">
        SNS topics delivering to this queue
      </h2>
      {body}
      <p className="text-xs text-muted-foreground">
        EventBridge rules can send here too; a rule&apos;s targets show them.
      </p>
    </section>
  )
}
