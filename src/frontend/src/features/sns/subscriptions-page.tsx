import { useNavigate } from "@tanstack/react-router"
import { UsersIcon } from "lucide-react"
import { useId, useState } from "react"
import { pendingConfirmation } from "@/api/sns/client"
import { useAllSubscriptions } from "@/api/sns/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { arnName } from "@/lib/arn"

/** Every subscription of every topic: what feeds each queue, function or endpoint. */
export function SubscriptionsPage() {
  const where = useWhere()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="subscriptions-title">
      <PageBreadcrumb crumbs={[{ label: "SNS" }, { label: "Subscriptions" }]} />
      <h1 id="subscriptions-title" className="font-heading text-lg font-medium">
        SNS subscriptions
      </h1>
      <p className="text-sm text-muted-foreground">
        Every topic&apos;s subscriptions, to see what feeds a queue or a function.
      </p>
      <SubscriptionTable where={where} />
    </section>
  )
}

function SubscriptionTable({ where }: { where: RegionParams }) {
  const subscriptions = useAllSubscriptions(where)
  const navigate = useNavigate()
  const [filter, setFilter] = useState("")
  const filterId = useId()

  if (subscriptions.isPending) {
    return <Skeleton className="h-24" />
  }
  if (subscriptions.isError) {
    return <CallFailed error={subscriptions.error}>Couldn't list subscriptions</CallFailed>
  }
  if (subscriptions.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UsersIcon />
          </EmptyMedia>
          <EmptyTitle>No subscriptions yet</EmptyTitle>
          <EmptyDescription>Subscribe an endpoint on a topic&apos;s page.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const wanted = filter.trim().toLowerCase()
  const shown = subscriptions.data.filter(
    (s) =>
      wanted === "" ||
      s.endpoint.toLowerCase().includes(wanted) ||
      s.topicArn.toLowerCase().includes(wanted),
  )
  return (
    <>
      <Field className="max-w-sm">
        <FieldLabel htmlFor={filterId} className="sr-only">
          Filter subscriptions
        </FieldLabel>
        <Input
          id={filterId}
          type="search"
          placeholder="Filter by topic or endpoint"
          value={filter}
          onValueChange={(next) => setFilter(next)}
        />
      </Field>
      <Table aria-labelledby="subscriptions-title">
        <TableHeader>
          <TableRow>
            <TableHead>Topic</TableHead>
            <TableHead>Protocol</TableHead>
            <TableHead>Endpoint</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((s) => {
            const topic = arnName(s.topicArn)
            return (
              <TableRow key={`${s.topicArn} ${s.protocol} ${s.endpoint}`}>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto px-0"
                    onClick={() => navigate({ to: "/sns/topics/$topic", params: { topic } })}
                  >
                    {topic}
                  </Button>
                </TableCell>
                <TableCell>{s.protocol}</TableCell>
                <TableCell className="font-mono text-xs break-all">
                  {s.protocol === "sqs" ? (
                    <Button
                      variant="link"
                      className="h-auto px-0 font-mono text-xs"
                      onClick={() =>
                        navigate({ to: "/sqs/$queue", params: { queue: arnName(s.endpoint) } })
                      }
                    >
                      {arnName(s.endpoint)}
                    </Button>
                  ) : (
                    s.endpoint
                  )}
                </TableCell>
                <TableCell>
                  {s.arn === pendingConfirmation ? (
                    <Badge variant="outline">Pending</Badge>
                  ) : (
                    <Badge variant="secondary">Confirmed</Badge>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </>
  )
}
