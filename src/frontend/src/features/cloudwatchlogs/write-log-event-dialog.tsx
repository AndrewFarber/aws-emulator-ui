import { PenLineIcon } from "lucide-react"
import { useState } from "react"

import { useLogStreams, useWriteLogEvent } from "@/api/cloudwatchlogs/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The stream choice for a new stream. A stream's name can't hold "*", so it can't clash. */
const newStream = "*new*"

/** Writes one log event, timestamped now, to an existing stream or a new one. */
export function WriteLogEventDialog({
  instance,
  group,
  stream,
  onWritten,
}: {
  instance: string
  group: string
  /** The stream to suggest, such as the one shown. */
  stream: string | undefined
  onWritten: (stream: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState(stream ?? newStream)
  const [name, setName] = useState("")
  const [message, setMessage] = useState("")
  const streams = useLogStreams(instance, group)
  const write = useWriteLogEvent(instance, group)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setChoice(stream ?? newStream)
    } else {
      setName("")
      setMessage("")
      write.reset()
    }
  }

  const creating = choice === newStream
  const target = creating ? name.trim() : choice

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await write.mutateAsync({ stream: target, newStream: creating, message })
    } catch {
      return // shown under the form
    }
    toast.success(`Wrote a log event to ${target}`)
    onOpenChange(false)
    onWritten(target)
  }

  const options = [
    { value: newStream, label: "New stream…" },
    ...(streams.data ?? []).map((s) => ({ value: s.name, label: s.name })),
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PenLineIcon data-icon="inline-start" />
        Write a log event
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Write a log event to {group}</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Log stream</FieldLabel>
            <Select value={choice} onValueChange={(next) => setChoice(next ?? newStream)}>
              <SelectTrigger aria-label="Log stream" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option.value} value={option.value} label={option.label}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {creating && (
            <Field>
              <FieldLabel htmlFor="log-stream-name">New stream name</FieldLabel>
              <Input
                id="log-stream-name"
                autoComplete="off"
                spellCheck={false}
                required
                placeholder="test"
                value={name}
                onValueChange={(value) => setName(value)}
              />
              <FieldDescription>Up to 512 characters, without : or *.</FieldDescription>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="log-event-message">Message</FieldLabel>
            <Textarea
              id="log-event-message"
              autoFocus
              required
              className="min-h-24 font-mono text-xs"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <FieldDescription>Sent as one event, timestamped now.</FieldDescription>
          </Field>
          {write.isError && <FieldError>{errorMessage(write.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!target || !message || write.isPending}>
              {write.isPending ? "Writing…" : "Write"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
