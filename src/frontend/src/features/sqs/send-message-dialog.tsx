import { SendIcon } from "lucide-react"
import { useState } from "react"
import { useSendCopies, useSendMessage } from "@/api/sqs/queries"
import {
  type AttributeRow,
  attributeRowsProblem,
  copiesProblem,
  maxCopies,
  messageAttributes,
  needsDeduplicationId,
  type OutgoingMessage,
} from "@/api/sqs/send"
import type { RegionParams } from "@/api/types"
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
import { whereText } from "@/lib/region-choice"
import { AttributeRows } from "./attribute-rows"

/**
 * Sends a message, or copies of it. A FIFO queue needs a message group, and a
 * deduplication ID unless it deduplicates by content: one left empty is
 * generated, shown here before it's sent and in the result after.
 */
export function SendMessageDialog({
  where,
  queue,
  url,
  fifo,
  contentBasedDeduplication,
}: {
  where: RegionParams
  queue: string
  url: string
  fifo: boolean
  contentBasedDeduplication: boolean
}) {
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState("")
  const [delay, setDelay] = useState("")
  const [group, setGroup] = useState("")
  const [deduplication, setDeduplication] = useState("")
  const [rows, setRows] = useState<AttributeRow[]>([])
  const [copies, setCopies] = useState("1")
  const [failures, setFailures] = useState<string[]>([])
  // The ID a FIFO message gets when the field is left empty, made when the dialog opens.
  const [generated, setGenerated] = useState(() => crypto.randomUUID())
  const send = useSendMessage(where)
  const sendCopies = useSendCopies(where, url)
  const generates = needsDeduplicationId(fifo, contentBasedDeduplication)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setBody("")
      setDelay("")
      setGroup("")
      setDeduplication("")
      setRows([])
      setCopies("1")
      setFailures([])
      setGenerated(crypto.randomUUID())
      send.reset()
      sendCopies.reset()
    }
  }

  const attributesProblem = attributeRowsProblem(rows)
  const countProblem = copiesProblem(copies)
  const count = Number(copies)
  const deduplicationId = deduplication.trim() || (generates ? generated : undefined)

  const outgoing = (): OutgoingMessage => ({
    body,
    delaySeconds: !fifo && delay ? Number(delay) : undefined,
    groupId: fifo ? group.trim() : undefined,
    deduplicationId: fifo ? deduplicationId : undefined,
    attributes: messageAttributes(rows),
  })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFailures([])
    if (count > 1) {
      let result: { sent: number; failures: string[] }
      try {
        result = await sendCopies.mutateAsync({
          message: outgoing(),
          count,
          newId: () => crypto.randomUUID(),
        })
      } catch {
        return // shown under the form
      }
      if (result.failures.length > 0) {
        setFailures(result.failures)
        return
      }
      toast.success(`Sent ${result.sent} messages to ${queue}`)
      onOpenChange(false)
      return
    }
    let messageId: string | undefined
    try {
      const output = await send.mutateAsync({ url, message: outgoing() })
      messageId = output.MessageId
    } catch {
      return // shown under the form
    }
    const ids = [
      messageId && `Message ID ${messageId}`,
      fifo && deduplicationId && `deduplication ID ${deduplicationId}`,
    ].filter(Boolean)
    toast.success(`Sent a message to ${queue}`, { description: ids.join("; ") || undefined })
    onOpenChange(false)
  }

  const pending = send.isPending || sendCopies.isPending
  const ready =
    body !== "" &&
    (!fifo || group.trim() !== "") &&
    attributesProblem === undefined &&
    countProblem === undefined

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <SendIcon data-icon="inline-start" />
        Send message
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Send a message to {queue}</DialogTitle>
            <DialogDescription>
              In {whereText(where)} only; nothing reaches real AWS.
            </DialogDescription>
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
            <>
              <Field>
                <FieldLabel htmlFor="message-group">Message group</FieldLabel>
                <Input
                  id="message-group"
                  required
                  value={group}
                  onValueChange={(value) => setGroup(value)}
                />
                <FieldDescription>Messages in one group arrive in order.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="message-deduplication">Deduplication ID</FieldLabel>
                <Input
                  id="message-deduplication"
                  autoComplete="off"
                  spellCheck={false}
                  value={deduplication}
                  onValueChange={(value) => setDeduplication(value)}
                />
                <FieldDescription>
                  {generates
                    ? `This queue needs one. Left empty, the message gets ${generated}.`
                    : "Optional: this queue deduplicates by content within 5 minutes."}
                </FieldDescription>
              </Field>
            </>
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
          <Field>
            <FieldLabel>Message attributes</FieldLabel>
            <AttributeRows rows={rows} onChange={setRows} />
            <FieldDescription>
              What SNS filter policies and many consumers read, beside the body.
            </FieldDescription>
            {rows.length > 0 && attributesProblem && <FieldError>{attributesProblem}</FieldError>}
          </Field>
          <Field data-invalid={countProblem !== undefined || undefined}>
            <FieldLabel htmlFor="message-copies">Copies</FieldLabel>
            <Input
              id="message-copies"
              type="number"
              min={1}
              max={maxCopies}
              className="w-24"
              value={copies}
              onValueChange={(value) => setCopies(value)}
              aria-invalid={countProblem !== undefined || undefined}
            />
            <FieldDescription>
              {countProblem ??
                (fifo
                  ? "More than 1 sends copies 10 at a time, each with its own deduplication ID."
                  : "More than 1 sends copies 10 at a time.")}
            </FieldDescription>
          </Field>
          {send.isError && <FieldError>{errorMessage(send.error)}</FieldError>}
          {sendCopies.isError && <FieldError>{errorMessage(sendCopies.error)}</FieldError>}
          {failures.length > 0 && (
            <FieldError>
              {failures.length} {failures.length === 1 ? "copy" : "copies"} failed:{" "}
              {failures.join("; ")}
            </FieldError>
          )}
          <DialogFooter>
            <Button type="submit" disabled={!ready || pending}>
              {pending ? "Sending…" : count > 1 ? `Send ${count} copies` : "Send"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
