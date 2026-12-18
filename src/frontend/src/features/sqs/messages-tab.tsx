import { DownloadIcon, EyeIcon, InboxIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react"
import { useState } from "react"

import type { QueueState, ReceivedMessage } from "@/api/sqs/client"
import { useDeleteMessage, useDeleteMessages, useReceiveMessages } from "@/api/sqs/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { errorMessage, formatFileSize } from "@/lib/format"
import { MessagePanel, messageTime } from "./message-panel"

/** How the last batch of messages was read. */
export type Reading = "shown" | "received"

/** The longest a receive waits for a message to arrive (a long poll), as SQS allows. */
const maxWaitSeconds = 20

/**
 * The queue's messages, on request. SQS can't look without receiving, so
 * "Show messages" receives with a visibility timeout of 0: the messages stay
 * available to every consumer. "Receive as a consumer" hides them, in flight,
 * until they're deleted here or their timeout runs out. Either way each read
 * counts as a receive, so nothing reads the queue unasked, and a read takes
 * at most 10 messages, as one ReceiveMessage does.
 */
export function MessagesTab({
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
  const { url } = state
  const [visibility, setVisibility] = useState(String(state.visibilityTimeout))
  const [wait, setWait] = useState("0")
  const [received, setReceived] = useState<ReceivedMessage[] | undefined>(undefined)
  const [reading, setReading] = useState<Reading>("shown")
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<string | undefined>(undefined)
  const receive = useReceiveMessages(instance, url)
  const remove = useDeleteMessage(instance, url)
  const removeMany = useDeleteMessages(instance, url)

  const read = async (how: Reading) => {
    try {
      const visibilitySeconds = how === "shown" ? 0 : Number(visibility) || 0
      const waitSeconds = Math.min(Math.max(Number(wait) || 0, 0), maxWaitSeconds)
      setReceived(await receive.mutateAsync({ visibilitySeconds, waitSeconds }))
      setReading(how)
      setPicked(new Set())
      setOpen(undefined)
    } catch {
      // shown below
    }
  }

  /** Takes messages that are gone (deleted, moved) off the list. */
  const drop = (ids: string[]) => {
    setReceived((list) => list?.filter((m) => !ids.includes(m.id)))
    setPicked((set) => new Set([...set].filter((id) => !ids.includes(id))))
    setOpen((id) => (id && ids.includes(id) ? undefined : id))
  }

  const deleteOne = async (message: ReceivedMessage) => {
    await remove.mutateAsync(message.receiptHandle)
    drop([message.id])
  }

  const deletePicked = async () => {
    const messages = (received ?? []).filter((m) => picked.has(m.id))
    const failures = await removeMany.mutateAsync(messages.map((m) => m.receiptHandle))
    if (failures.length > 0) throw new Error(failures.join("; "))
    drop(messages.map((m) => m.id))
  }

  const list = received ?? []
  const shown = list.find((m) => m.id === open)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={receive.isPending} onClick={() => read("shown")}>
          <EyeIcon data-icon="inline-start" />
          Show messages
        </Button>
        <Button variant="outline" disabled={receive.isPending} onClick={() => read("received")}>
          <DownloadIcon data-icon="inline-start" />
          Receive as a consumer
        </Button>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <label htmlFor="visibility-timeout">keeping them in flight for</label>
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
          <span>s; waiting up to</span>
          <Input
            aria-label="Wait time in seconds"
            type="number"
            min={0}
            max={maxWaitSeconds}
            className="w-20"
            value={wait}
            onValueChange={(value) => setWait(value)}
          />
          <span>s for one to arrive</span>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Show messages reads up to 10 and leaves them available. Each read still counts as a receive.
        A wait above 0 s keeps the read open until a message arrives.
      </p>
      {state.settings.deadLetter && (
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>Reading here can move messages to the dead-letter queue</AlertTitle>
          <AlertDescription>
            Each read counts as a receive, and this queue moves a message to{" "}
            {state.settings.deadLetter.name} once it has been received more than{" "}
            {state.settings.deadLetter.maxReceiveCount} times.
          </AlertDescription>
        </Alert>
      )}
      {receive.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t read messages</AlertTitle>
          <AlertDescription>{errorMessage(receive.error)}</AlertDescription>
        </Alert>
      )}
      {received?.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>No messages available</EmptyTitle>
            <EmptyDescription>
              Messages in flight or delayed can&apos;t be read until they&apos;re available again.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {list.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {reading === "shown"
              ? `${list.length} shown; still available.`
              : `${list.length} received; in flight until deleted or ${visibility || 0} s pass.`}
          </p>
          {picked.size > 0 && (
            <ConfirmButton
              trigger={<Button variant="outline" size="sm" />}
              title={`Delete ${picked.size} ${picked.size === 1 ? "message" : "messages"}?`}
              description="Deleting a received message is how a consumer says it's done. It can't be undone."
              confirmLabel="Delete"
              agentConfirm={`Permanently deletes ${picked.size} messages from queue ${queue}`}
              done={`Deleted ${picked.size} ${picked.size === 1 ? "message" : "messages"}`}
              failed="Couldn't delete every message"
              onConfirm={deletePicked}
            >
              <Trash2Icon data-icon="inline-start" />
              Delete {picked.size} {picked.size === 1 ? "message" : "messages"}
            </ConfirmButton>
          )}
        </div>
      )}
      <div
        className={
          shown ? "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_28rem]" : "flex flex-col"
        }
      >
        <MessageList
          messages={list}
          picked={picked}
          open={open}
          onPick={setPicked}
          onOpen={(id) => setOpen((current) => (current === id ? undefined : id))}
          onDelete={deleteOne}
        />
        {shown && (
          <MessagePanel
            instance={instance}
            queue={queue}
            state={state}
            message={shown}
            reading={reading}
            onClose={() => setOpen(undefined)}
            onGone={() => drop([shown.id])}
            onOpenQueue={onOpenQueue}
          />
        )}
      </div>
    </div>
  )
}

/** The messages read, one compact row each: choose one to see it whole beside the list. */
function MessageList({
  messages,
  picked,
  open,
  onPick,
  onOpen,
  onDelete,
}: {
  messages: ReceivedMessage[]
  picked: Set<string>
  open: string | undefined
  onPick: (picked: Set<string>) => void
  onOpen: (id: string) => void
  onDelete: (message: ReceivedMessage) => Promise<void>
}) {
  const all = messages.map((m) => m.id)
  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked)
    if (on) next.add(id)
    else next.delete(id)
    onPick(next)
  }
  const row = "grid grid-cols-[1rem_8rem_9rem_4rem_5rem_minmax(0,1fr)_2rem] items-center gap-3"
  return (
    <div className="flex min-w-0 flex-col gap-1 overflow-x-auto">
      {messages.length > 0 && (
        <div className={`${row} px-2 text-xs text-muted-foreground`}>
          <Checkbox
            aria-label="Pick all messages"
            checked={
              picked.size === 0 ? false : picked.size === all.length ? true : "indeterminate"
            }
            onCheckedChange={(on) => onPick(new Set(on === true ? all : []))}
          />
          <span>ID</span>
          <span>Sent</span>
          <span className="text-right">Receives</span>
          <span className="text-right">Size</span>
          <span>Body</span>
          <span className="sr-only">Actions</span>
        </div>
      )}
      <ul aria-label="Received messages" className="flex flex-col gap-1">
        {messages.map((message) => (
          <li
            key={message.id}
            data-open={message.id === open || undefined}
            className={`${row} rounded-md border px-2 py-1 text-xs data-open:bg-muted/60`}
          >
            <Checkbox
              aria-label={`Pick message ${message.id}`}
              checked={picked.has(message.id)}
              onCheckedChange={(on) => toggle(message.id, on === true)}
            />
            <Button
              variant="link"
              size="xs"
              className="justify-start truncate px-0 font-mono"
              aria-label={`Open message ${message.id}`}
              onClick={() => onOpen(message.id)}
            >
              {message.id}
            </Button>
            <span className="tabular-nums text-muted-foreground">
              {message.sentAt ? messageTime(message.sentAt) : "—"}
            </span>
            <span className="text-right tabular-nums">{message.receiveCount}</span>
            <span className="text-right tabular-nums text-muted-foreground">
              {formatFileSize(message.size)}
            </span>
            <span className="truncate font-mono" title={message.body}>
              {message.body}
            </span>
            <ConfirmDelete
              what={`message ${message.id}`}
              description="Deleting a received message is how a consumer says it's done."
              onConfirm={() => onDelete(message)}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
