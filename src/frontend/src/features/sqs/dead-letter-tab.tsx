import { ArrowRightIcon } from "lucide-react"

import type { MoveTask, Queue, QueueState } from "@/api/sqs/client"
import { queueNameFromArn } from "@/api/sqs/map"
import { useCancelRedrive, useDeadLetterSources, useMoveTasks } from "@/api/sqs/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { messageTime } from "./message-panel"
import { RedriveDialog } from "./redrive-dialog"

/**
 * Dead-letter queues, joined up: where this queue's failed messages go and,
 * when other queues send theirs here, those queues, Redrive back to them (or
 * to another queue), and the latest redrive's progress, with Cancel.
 */
export function DeadLetterTab({
  instance,
  queue,
  state,
  onOpenQueue,
}: {
  instance: string
  queue: string
  state: QueueState
  onOpenQueue: (name: string) => void
}) {
  const deadLetter = state.settings.deadLetter
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="own-dlq-title" className="flex flex-col gap-2">
        <h2 id="own-dlq-title" className="font-heading font-medium">
          This queue&apos;s dead-letter queue
        </h2>
        {deadLetter ? (
          <p className="text-sm">
            A message received more than {deadLetter.maxReceiveCount}{" "}
            {deadLetter.maxReceiveCount === 1 ? "time" : "times"} moves to{" "}
            <Button
              variant="link"
              size="xs"
              className="h-auto px-0 text-sm"
              onClick={() => onOpenQueue(deadLetter.name)}
            >
              {deadLetter.name}
            </Button>
            .
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            None: messages stay here however often they&apos;re received. Edit settings sets one.
          </p>
        )}
      </section>
      <Sources instance={instance} queue={queue} state={state} onOpenQueue={onOpenQueue} />
    </div>
  )
}

/** The queues that use this one as their dead-letter queue, and redriving to them. */
function Sources({
  instance,
  queue,
  state,
  onOpenQueue,
}: {
  instance: string
  queue: string
  state: QueueState
  onOpenQueue: (name: string) => void
}) {
  const sources = useDeadLetterSources(instance, state.url)
  const isDeadLetterQueue = (sources.data?.length ?? 0) > 0

  let body: React.ReactNode
  if (sources.isPending) {
    body = <Skeleton className="h-12" />
  } else if (sources.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list the queues that use this one</AlertTitle>
        <AlertDescription>{errorMessage(sources.error)}</AlertDescription>
      </Alert>
    )
  } else if (!isDeadLetterQueue) {
    body = (
      <p className="text-sm text-muted-foreground">
        No queue sends its failed messages here, so there&apos;s nothing to redrive.
      </p>
    )
  } else {
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SourceList sources={sources.data} onOpenQueue={onOpenQueue} />
          <RedriveDialog
            instance={instance}
            queue={queue}
            state={state}
            sources={sources.data}
          />
        </div>
        <LatestRedrive instance={instance} queue={queue} arn={state.arn} />
      </div>
    )
  }

  return (
    <section aria-labelledby="sources-title" className="flex flex-col gap-2">
      <h2 id="sources-title" className="font-heading font-medium">
        Dead-letter queue for
      </h2>
      {body}
    </section>
  )
}

function SourceList({
  sources,
  onOpenQueue,
}: {
  sources: Queue[]
  onOpenQueue: (name: string) => void
}) {
  return (
    <ul aria-label="Source queues" className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
      {sources.map((source) => (
        <li key={source.url}>
          <Button
            variant="link"
            size="xs"
            className="h-auto px-0 text-sm"
            onClick={() => onOpenQueue(source.name)}
          >
            {source.name}
          </Button>
        </li>
      ))}
    </ul>
  )
}

/** The newest redrive from this queue: its status and counts, polled while it runs. */
function LatestRedrive({ instance, queue, arn }: { instance: string; queue: string; arn: string }) {
  const tasks = useMoveTasks(instance, arn, true)
  const cancel = useCancelRedrive(instance)

  if (tasks.isPending) return <Skeleton className="h-12" />
  if (tasks.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read the redrives</AlertTitle>
        <AlertDescription>{errorMessage(tasks.error)}</AlertDescription>
      </Alert>
    )
  }
  const latest: MoveTask | undefined = tasks.data[0]
  if (!latest) {
    return <p className="text-sm text-muted-foreground">No redrive yet.</p>
  }
  const destination = latest.destinationArn
    ? queueNameFromArn(latest.destinationArn)
    : "their source queues"
  return (
    <section
      aria-label="Latest redrive"
      className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">Latest redrive</span>
          <Badge variant={latest.status === "FAILED" ? "destructive" : "secondary"}>
            {latest.status}
          </Badge>
          <span className="flex items-center gap-1 text-muted-foreground">
            <ArrowRightIcon className="size-3.5" aria-hidden />
            to {destination}
            {latest.startedAt && `, started ${messageTime(latest.startedAt)}`}
          </span>
        </div>
        {latest.status === "RUNNING" && (
          <ConfirmButton
            trigger={<Button variant="outline" size="sm" />}
            title="Cancel the redrive?"
            description="Messages already moved stay where they went; the rest stay here."
            confirmLabel="Cancel redrive"
            agentConfirm={`Cancels the redrive from queue ${queue}`}
            done="Cancelling the redrive"
            failed="Couldn't cancel the redrive"
            onConfirm={() => cancel.mutateAsync(latest.handle)}
          >
            Cancel
          </ConfirmButton>
        )}
      </div>
      <p className="tabular-nums">
        Moved {latest.moved}
        {latest.toMove === undefined ? "" : ` of ${latest.toMove}`}
        {latest.maxPerSecond ? `, at most ${latest.maxPerSecond} a second` : ""}
      </p>
      {latest.failureReason && <p className="text-destructive">{latest.failureReason}</p>}
    </section>
  )
}
