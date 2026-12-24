import { PenLineIcon } from "lucide-react"
import { useState } from "react"
import { useLogStreams, useWriteLogEvent } from "@/api/cloudwatchlogs/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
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
import { whereText } from "@/lib/region-choice"

/** The stream choice for a new stream. A stream's name can't hold "*", so it can't clash. */
const newStream = "*new*"

/** Writes one log event, timestamped now, to an existing stream or a new one. */
export function WriteLogEventDialog({
  where,
  group,
  stream,
  onWritten,
}: {
  where: RegionParams
  group: string
  /** The stream to suggest, such as the one shown. */
  stream: string | undefined
  onWritten: (stream: string) => void
}) {
  const [choice, setChoice] = useState(stream ?? newStream)
  const [name, setName] = useState("")
  const [message, setMessage] = useState("")
  const streams = useLogStreams(where, group)
  const write = useWriteLogEvent(where, group)

  const dialog = useFormDialog({
    mutation: write,
    onOpen: () => setChoice(stream ?? newStream),
    onClose: () => {
      setName("")
      setMessage("")
    },
  })

  const creating = choice === newStream
  const target = creating ? name.trim() : choice

  async function save() {
    await write.mutateAsync({ stream: target, newStream: creating, message })
    toast.success(`Wrote a log event to ${target}`)
    onWritten(target)
  }

  const options = [
    { value: newStream, label: "New stream…" },
    ...(streams.data ?? []).map((s) => ({ value: s.name, label: s.name })),
  ]

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PenLineIcon data-icon="inline-start" />
          Write a log event
        </>
      }
      title={<>Write a log event to {group}</>}
      description={<>In {whereText(where)} only; nothing reaches real AWS.</>}
      mutation={write}
      onSubmit={save}
      submitLabel="Write"
      pendingLabel="Writing…"
      disabled={!target || !message}
    >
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
    </FormDialog>
  )
}
