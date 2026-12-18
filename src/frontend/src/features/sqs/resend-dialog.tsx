import { ArrowRightLeftIcon, RepeatIcon } from "lucide-react"
import { useId, useState } from "react"

import type { ReceivedMessage } from "@/api/sqs/client"
import { useMoveMessage, useQueues, useSendMessage } from "@/api/sqs/queries"
import type { OutgoingMessage } from "@/api/sqs/send"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The suffix SQS requires on a FIFO queue's name. */
const fifoSuffix = ".fifo"

/**
 * Sends a received message's body and message attributes to a queue: this one
 * or another. Move then deletes it here. A FIFO destination needs a group;
 * each send gets a new deduplication ID, so SQS doesn't drop it as a repeat.
 */
export function ResendDialog({
  instance,
  queue,
  url,
  message,
  onMoved,
}: {
  instance: string
  queue: string
  url: string
  message: ReceivedMessage
  onMoved: () => void
}) {
  const groupId = useId()
  const [open, setOpen] = useState(false)
  const [destination, setDestination] = useState(url)
  const [group, setGroup] = useState(message.groupId ?? "")
  const queues = useQueues(instance)
  const send = useSendMessage(instance)
  const move = useMoveMessage(instance, url)

  const chosen = (queues.data ?? []).find((q) => q.url === destination)
  const destinationName = chosen?.name ?? queue
  const fifo = destinationName.endsWith(fifoSuffix)
  const ready = destination !== "" && (!fifo || group.trim() !== "")

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setDestination(url)
      setGroup(message.groupId ?? "")
      send.reset()
      move.reset()
    }
  }

  const outgoing = (): OutgoingMessage => ({
    body: message.body,
    attributes: message.sendableAttributes,
    ...(fifo ? { groupId: group.trim(), deduplicationId: crypto.randomUUID() } : {}),
  })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await send.mutateAsync({ url: destination, message: outgoing() })
    } catch {
      return // shown under the form
    }
    toast.success(`Sent the message again to ${destinationName}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <RepeatIcon data-icon="inline-start" />
        Send again or move
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Send message {message.id} again</DialogTitle>
            <DialogDescription>
              Its body and message attributes go as a new message. Move also deletes it from{" "}
              {queue}.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Queue</FieldLabel>
            <Select
              value={destination}
              onValueChange={(next) => setDestination((next as string | null) ?? "")}
            >
              <SelectTrigger aria-label="Destination queue" className="w-full">
                <SelectValue placeholder="Pick a queue" />
              </SelectTrigger>
              <SelectContent>
                {(queues.data ?? []).map((q) => (
                  <SelectItem key={q.url} value={q.url} label={q.name}>
                    {q.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {fifo && (
            <Field>
              <FieldLabel htmlFor={groupId}>Message group</FieldLabel>
              <Input
                id={groupId}
                required
                value={group}
                onValueChange={(value) => setGroup(value)}
              />
              <FieldDescription>
                {destinationName} is a FIFO queue. The message gets a new deduplication ID.
              </FieldDescription>
            </Field>
          )}
          {send.isError && <FieldError>{errorMessage(send.error)}</FieldError>}
          {move.isError && <FieldError>{errorMessage(move.error)}</FieldError>}
          <DialogFooter>
            <ConfirmButton
              trigger={
                <Button type="button" variant="outline" disabled={!ready || destination === url} />
              }
              title={`Move message ${message.id} to ${destinationName}?`}
              description={`It's sent to ${destinationName}, then deleted from ${queue}.`}
              confirmLabel="Move"
              agentConfirm={`Moves message ${message.id} from queue ${queue} to ${destinationName}`}
              done={`Moved the message to ${destinationName}`}
              failed="Couldn't move the message"
              onConfirm={async () => {
                await move.mutateAsync({ message, to: destination, outgoing: outgoing() })
                onOpenChange(false)
                onMoved()
              }}
            >
              <ArrowRightLeftIcon data-icon="inline-start" />
              Move
            </ConfirmButton>
            <Button type="submit" disabled={!ready || send.isPending}>
              {send.isPending ? "Sending…" : "Send again"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
