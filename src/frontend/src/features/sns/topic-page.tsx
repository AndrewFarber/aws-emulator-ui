import { useNavigate, useParams } from "@tanstack/react-router"
import { UnplugIcon, UsersIcon } from "lucide-react"

import {
  pendingConfirmation,
  type Subscription,
  type TopicDetails,
  topicName,
} from "@/api/sns/client"
import { useSubscriptions, useTopic, useUnsubscribe } from "@/api/sns/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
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
import { PublishDialog } from "./publish-dialog"
import { SubscribeDialog } from "./subscribe-dialog"

/** One topic: its settings, its subscriptions, subscribing and publishing. */
export function TopicPage() {
  const instance = useHealthyInstance()
  const { topic } = useParams({ from: "/sns/$topic" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="topic-title">
      <PageBreadcrumb
        crumbs={[{ label: "SNS", onOpen: () => navigate({ to: "/sns" }) }, { label: topic }]}
      />
      {instance ? (
        <TopicView instance={instance} topic={topic} />
      ) : (
        <h1 id="topic-title" className="font-heading text-lg font-medium">
          {topic}
        </h1>
      )}
    </section>
  )
}

function TopicView({ instance, topic }: { instance: string; topic: string }) {
  const details = useTopic(instance, topic)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open topic {topic}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const { arn } = details.data
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="topic-title" className="font-heading text-lg font-medium">
            {topic}
          </h1>
          <p className="truncate font-mono text-xs text-muted-foreground">{arn}</p>
        </div>
        <div className="flex gap-2">
          <PublishDialog instance={instance} topic={details.data} />
          <SubscribeDialog instance={instance} topic={details.data} />
        </div>
      </div>
      <Settings details={details.data} />
      <Subscriptions instance={instance} arn={arn} />
    </div>
  )
}

function Settings({ details }: { details: TopicDetails }) {
  const counts = [
    { label: "Confirmed subscriptions", value: details.confirmed },
    { label: "Pending subscriptions", value: details.pending },
  ]
  return (
    <dl aria-label="Topic" className="grid grid-cols-2 gap-3 sm:max-w-md">
      {counts.map((count) => (
        <div key={count.label} className="rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">{count.label}</dt>
          <dd className="text-lg font-medium tabular-nums">{count.value}</dd>
        </div>
      ))}
      <p className="col-span-2 text-xs text-muted-foreground">
        {details.fifo ? "FIFO topic" : "Standard topic"}
        {details.fifo &&
          (details.contentBasedDeduplication
            ? ", deduplicated by content"
            : ", deduplicated by each message's ID")}
        . Display name: {details.displayName || "none"}.
      </p>
    </dl>
  )
}

function Subscriptions({ instance, arn }: { instance: string; arn: string }) {
  const subscriptions = useSubscriptions(instance, arn)

  if (subscriptions.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (subscriptions.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list subscriptions</AlertTitle>
        <AlertDescription>{errorMessage(subscriptions.error)}</AlertDescription>
      </Alert>
    )
  }
  if (subscriptions.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UsersIcon />
          </EmptyMedia>
          <EmptyTitle>No subscriptions yet</EmptyTitle>
          <EmptyDescription>
            Subscribe an SQS queue, then publish: the message shows up in the queue.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Subscriptions">
      <TableHeader>
        <TableRow>
          <TableHead>Protocol</TableHead>
          <TableHead>Endpoint</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {/* A pending subscription's ARN isn't unique; its protocol and endpoint are. */}
        {subscriptions.data.map((s) => (
          <TableRow key={`${s.protocol} ${s.endpoint}`}>
            <TableCell>{s.protocol}</TableCell>
            <TableCell>
              <Endpoint subscription={s} />
            </TableCell>
            <TableCell>
              {s.arn === pendingConfirmation ? (
                <Badge variant="outline">Pending</Badge>
              ) : (
                <Badge variant="secondary">Confirmed</Badge>
              )}
            </TableCell>
            <TableCell>
              {s.arn !== pendingConfirmation && (
                <UnsubscribeButton instance={instance} subscription={s} />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** An SQS endpoint opens its queue, where the topic's messages arrive. */
function Endpoint({ subscription }: { subscription: Subscription }) {
  const navigate = useNavigate()
  if (subscription.protocol !== "sqs") {
    return <span className="font-mono text-xs">{subscription.endpoint}</span>
  }
  const queue = topicName(subscription.endpoint)
  return (
    <Button
      variant="link"
      className="h-auto px-0 font-mono text-xs"
      title={subscription.endpoint}
      onClick={() => navigate({ to: "/sqs/$queue", params: { queue } })}
    >
      {queue}
    </Button>
  )
}

function UnsubscribeButton({
  instance,
  subscription,
}: {
  instance: string
  subscription: Subscription
}) {
  const unsubscribe = useUnsubscribe(instance)
  const what = `${subscription.protocol} subscription for ${subscription.endpoint}`
  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Unsubscribe ${what}`} />}
      title={`Unsubscribe ${subscription.endpoint}?`}
      description="The endpoint stops receiving this topic's messages."
      confirmLabel="Unsubscribe"
      agentConfirm={`Deletes the ${what}`}
      done={`Unsubscribed ${subscription.endpoint}`}
      failed={`Couldn't unsubscribe ${subscription.endpoint}`}
      onConfirm={() => unsubscribe.mutateAsync(subscription.arn)}
    >
      <UnplugIcon />
    </ConfirmButton>
  )
}
