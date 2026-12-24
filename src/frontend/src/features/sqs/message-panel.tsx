import { EyeIcon, XIcon } from "lucide-react"
import type { QueueState, ReceivedMessage } from "@/api/sqs/client"
import { jsonBody } from "@/api/sqs/map"
import { useDeleteMessage, useMakeVisible } from "@/api/sqs/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { arnName } from "@/lib/arn"
import { errorMessage, formatFileSize } from "@/lib/format"
import type { Reading } from "./messages-tab"
import { ResendDialog } from "./resend-dialog"

/** A message's times to the second: they're often seconds apart. */
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium" })

/** A message's time, as ISO 8601, in the person's own format. */
export function messageTime(iso: string): string {
  return timeFormat.format(new Date(iso))
}

/**
 * One message, whole: its body (JSON indented), its message attributes and its
 * system attributes apart, and what can be done with it: make it visible again
 * (after a consumer's receive), send it again or move it, delete it.
 */
export function MessagePanel({
  where,
  queue,
  state,
  message,
  reading,
  onClose,
  onGone,
  onOpenQueue,
}: {
  where: RegionParams
  queue: string
  state: QueueState
  message: ReceivedMessage
  reading: Reading
  onClose: () => void
  /** The message left the list: deleted or moved. */
  onGone: () => void
  onOpenQueue: (name: string) => void
}) {
  const remove = useDeleteMessage(where, state.url)
  const makeVisible = useMakeVisible(where, state.url)
  const json = jsonBody(message.body)

  async function onMakeVisible() {
    try {
      await makeVisible.mutateAsync(message.receiptHandle)
    } catch (err) {
      toast.error("Couldn't make the message visible", { description: errorMessage(err) })
      return
    }
    toast.success("The message is available again")
    onGone()
  }

  const details = [
    { label: "Sent", value: message.sentAt && messageTime(message.sentAt) },
    {
      label: "First received",
      value: message.firstReceivedAt && messageTime(message.firstReceivedAt),
    },
    { label: "Receive count", value: String(message.receiveCount) },
    { label: "Size", value: formatFileSize(message.size) },
    { label: "Message group", value: message.groupId },
    { label: "Deduplication ID", value: message.deduplicationId },
    { label: "Sequence number", value: message.sequenceNumber },
  ].filter((row) => row.value)
  // The attributes read into the rows above, and the dead-letter source, which links.
  const shownAbove = new Set([
    "SentTimestamp",
    "ApproximateFirstReceiveTimestamp",
    "ApproximateReceiveCount",
    "MessageGroupId",
    "MessageDeduplicationId",
    "SequenceNumber",
    "DeadLetterQueueSourceArn",
  ])
  const otherSystem = Object.entries(message.attributes).filter(([name]) => !shownAbove.has(name))

  return (
    <aside
      aria-label={`Message ${message.id}`}
      className="flex min-w-0 flex-col gap-3 rounded-lg border p-4 lg:sticky lg:top-4 lg:self-start"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <h2 className="truncate font-mono text-sm font-medium" title={message.id}>
            {message.id}
          </h2>
          <CopyButton text={message.id} what="message ID" />
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close the message" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <section aria-label="Body" className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">Body{json ? " (JSON)" : ""}</h3>
          <CopyButton text={message.body} what="message body" />
        </div>
        <pre className="max-h-80 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">
          {json ?? message.body}
        </pre>
      </section>
      <section aria-label="Message attributes" className="flex flex-col gap-1">
        <h3 className="text-xs font-medium text-muted-foreground">Message attributes</h3>
        {message.typedAttributes.length === 0 ? (
          <p className="text-xs text-muted-foreground">None.</p>
        ) : (
          <dl className="grid grid-cols-[auto_auto_1fr] gap-x-3 gap-y-0.5 text-xs">
            {message.typedAttributes.map((a) => (
              <div key={a.name} className="contents">
                <dt className="font-mono">{a.name}</dt>
                <dd className="text-muted-foreground">{a.dataType}</dd>
                <dd className="truncate font-mono" title={a.value}>
                  {a.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <section aria-label="Details" className="flex flex-col gap-1">
        <h3 className="text-xs font-medium text-muted-foreground">Details</h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          {details.map((row) => (
            <div key={row.label} className="contents">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="truncate font-mono">{row.value}</dd>
            </div>
          ))}
          {message.deadLetterSourceArn && (
            <div className="contents">
              <dt className="text-muted-foreground">From queue</dt>
              <dd>
                <Button
                  variant="link"
                  size="xs"
                  className="h-auto px-0 font-mono"
                  onClick={() => onOpenQueue(arnName(message.deadLetterSourceArn ?? ""))}
                >
                  {arnName(message.deadLetterSourceArn)}
                </Button>
              </dd>
            </div>
          )}
          {otherSystem.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="truncate font-mono" title={value}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="flex flex-wrap items-center gap-2">
        {reading === "received" && (
          <Button
            variant="outline"
            size="sm"
            disabled={makeVisible.isPending}
            onClick={onMakeVisible}
          >
            <EyeIcon data-icon="inline-start" />
            Make visible
          </Button>
        )}
        <ResendDialog
          where={where}
          queue={queue}
          url={state.url}
          message={message}
          onMoved={onGone}
        />
        <ConfirmDelete
          what={`message ${message.id}`}
          description="Deleting a received message is how a consumer says it's done."
          onConfirm={async () => {
            await remove.mutateAsync(message.receiptHandle)
            onGone()
          }}
        />
      </div>
    </aside>
  )
}
