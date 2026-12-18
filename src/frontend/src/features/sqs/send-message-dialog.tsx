import { SendIcon } from "lucide-react"
import { useState } from "react"

import { useSendMessage } from "@/api/sqs/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** Sends one message. A FIFO queue needs a message group. */
export function SendMessageDialog({
  instance,
  queue,
  url,
  fifo,
}: {
  instance: string
  queue: string
  url: string
  fifo: boolean
}) {
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState("")
  const [delay, setDelay] = useState("")
  const [group, setGroup] = useState("")
  const send = useSendMessage(instance, url)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setBody("")
      setDelay("")
      setGroup("")
      send.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await send.mutateAsync({
        body,
        delaySeconds: delay ? Number(delay) : undefined,
        groupId: fifo ? group.trim() : undefined,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Sent a message to ${queue}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <SendIcon data-icon="inline-start" />
        Send message
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Send a message to {queue}</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="message-body">Body</FieldLabel>
            <Textarea
              id="message-body"
              autoFocus
              required
              className="min-h-24 font-mono text-xs"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          {fifo ? (
            <Field>
              <FieldLabel htmlFor="message-group">Message group</FieldLabel>
              <Input
                id="message-group"
                required
                value={group}
                onValueChange={(value) => setGroup(value)}
              />
              <FieldDescription>
                Messages in one group arrive in order. The queue may need deduplication IDs, unless
                it deduplicates by content.
              </FieldDescription>
            </Field>
          ) : (
            <Field>
              <FieldLabel htmlFor="message-delay">Delay (seconds)</FieldLabel>
              <Input
                id="message-delay"
                type="number"
                min={0}
                max={900}
                className="w-32"
                value={delay}
                onValueChange={(value) => setDelay(value)}
              />
              <FieldDescription>Up to 900; the message is invisible until then.</FieldDescription>
            </Field>
          )}
          {send.isError && <FieldError>{errorMessage(send.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!body || (fifo && !group.trim()) || send.isPending}>
              {send.isPending ? "Sending…" : "Send"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
