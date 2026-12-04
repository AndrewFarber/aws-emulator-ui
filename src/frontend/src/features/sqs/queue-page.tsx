import { useNavigate, useParams } from "@tanstack/react-router"
import { DownloadIcon, EraserIcon, InboxIcon } from "lucide-react"
import { useState } from "react"

import type { Message, QueueDetails } from "@/api/client"
import { useDeleteMessage, usePurgeQueue, useQueue, useReceiveMessages } from "@/api/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { SendMessageDialog } from "./send-message-dialog"

/** One queue: its counts, sending, receiving and deleting messages, purging. */
export function QueuePage() {
  const instance = useHealthyInstance()
  const { queue } = useParams({ from: "/sqs/$queue" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="queue-title">
      <PageBreadcrumb
        crumbs={[{ label: "SQS", onOpen: () => navigate({ to: "/sqs" }) }, { label: queue }]}
      />
      {instance ? (
        <QueueView instance={instance} queue={queue} />
      ) : (
        <h1 id="queue-title" className="font-heading text-lg font-medium">
          {queue}
        </h1>
      )}
    </section>
  )
}

function QueueView({ instance, queue }: { instance: string; queue: string }) {
  const details = useQueue(instance, queue)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open queue {queue}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const { url } = details.data
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="queue-title" className="font-heading text-lg font-medium">
            {queue}
          </h1>
          <p className="truncate font-mono text-xs text-muted-foreground">{url}</p>
        </div>
        <div className="flex gap-2">
          <SendMessageDialog instance={instance} queue={queue} url={url} fifo={details.data.fifo} />
          <PurgeButton instance={instance} queue={queue} url={url} />
        </div>
      </div>
      <Counts details={details.data} />
      <Messages instance={instance} url={url} />
    </div>
  )
}

function Counts({ details }: { details: QueueDetails }) {
  const counts = [
    { label: "Available", value: details.available },
    { label: "In flight", value: details.inFlight },
    { label: "Delayed", value: details.delayed },
  ]
  return (
    <dl aria-label="Messages" className="grid grid-cols-3 gap-3 sm:max-w-md">
      {counts.map((count) => (
        <div key={count.label} className="rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">{count.label}</dt>
          <dd className="text-lg font-medium tabular-nums">{count.value}</dd>
        </div>
      ))}
      <p className="col-span-3 text-xs text-muted-foreground">
        {details.fifo ? "FIFO queue. " : ""}Received messages stay in flight for{" "}
        {details.visibilityTimeout} s by default; messages are kept{" "}
        {Math.round(details.retentionSeconds / 86_400)} days.
      </p>
    </dl>
  )
}

function PurgeButton({ instance, queue, url }: { instance: string; queue: string; url: string }) {
  const purge = usePurgeQueue(instance)
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Purge ${queue}?`}
      description="Every message in the queue is deleted. SQS allows one purge a minute."
      confirmLabel="Purge"
      agentConfirm={`Deletes every message in queue ${queue}`}
      done={`Purged ${queue}`}
      failed={`Couldn't purge ${queue}`}
      onConfirm={() => purge.mutateAsync(url)}
    >
      <EraserIcon data-icon="inline-start" />
      Purge
    </ConfirmButton>
  )
}

/**
 * Receives messages on request, as a consumer would: they stay in the queue,
 * in flight, until deleted here or until their visibility times out.
 */
function Messages({ instance, url }: { instance: string; url: string }) {
  const [visibility, setVisibility] = useState("30")
  const [received, setReceived] = useState<Message[] | undefined>(undefined)
  const receive = useReceiveMessages(instance, url)
  const remove = useDeleteMessage(instance, url)

  const receiveNow = async () => {
    try {
      setReceived(await receive.mutateAsync(Number(visibility) || 0))
    } catch {
      // shown below
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Button disabled={receive.isPending} onClick={receiveNow}>
          <DownloadIcon data-icon="inline-start" />
          Receive messages
        </Button>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <label htmlFor="visibility-timeout">In flight for</label>
          <Input
            id="visibility-timeout"
            aria-label="Visibility timeout in seconds"
            type="number"
            min={0}
            max={43_200}
            className="w-24"
            value={visibility}
            onValueChange={(value) => setVisibility(value)}
          />
          <span>s (0 leaves them visible)</span>
        </div>
      </div>
      {receive.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't receive messages</AlertTitle>
          <AlertDescription>{errorMessage(receive.error)}</AlertDescription>
        </Alert>
      )}
      {received?.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>No messages to receive</EmptyTitle>
            <EmptyDescription>Any others are in flight or delayed.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <ul aria-label="Received messages" className="flex flex-col gap-3">
        {(received ?? []).map((message) => (
          <li key={message.id} className="flex flex-col gap-2 rounded-lg border p-3">
            <div className="flex items-start justify-between gap-3">
              <span className="font-mono text-xs text-muted-foreground">{message.id}</span>
              <ConfirmDelete
                what={`message ${message.id}`}
                description="Deleting a received message is how a consumer says it's done."
                onConfirm={async () => {
                  await remove.mutateAsync(message.receiptHandle)
                  setReceived((list) => list?.filter((m) => m.id !== message.id))
                }}
              />
            </div>
            <pre className="max-h-48 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">
              {message.body}
            </pre>
            <Attributes values={{ ...message.messageAttributes, ...message.attributes }} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function Attributes({ values }: { values: Record<string, string> }) {
  const entries = Object.entries(values)
  if (entries.length === 0) return null
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
      {entries.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="truncate font-mono">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
