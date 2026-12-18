import { PlusIcon, SendIcon, XIcon } from "lucide-react"
import { useState } from "react"

import type { TopicDetails } from "@/api/sns/client"
import { usePublish } from "@/api/sns/queries"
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

/** One string message attribute, as a row of the form. */
type Attribute = { name: string; value: string }

/**
 * Publishes one message to every subscription of a topic, then shows the
 * message ID SNS returned. A FIFO topic needs a message group, and a
 * deduplication ID unless it deduplicates by content.
 */
export function PublishDialog({ instance, topic }: { instance: string; topic: TopicDetails }) {
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState("")
  const [subject, setSubject] = useState("")
  const [attributes, setAttributes] = useState<Attribute[]>([])
  const [group, setGroup] = useState("")
  const [deduplication, setDeduplication] = useState("")
  const [messageId, setMessageId] = useState<string | undefined>(undefined)
  const publish = usePublish(instance, topic.arn)

  const needsDeduplication = topic.fifo && !topic.contentBasedDeduplication

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setBody("")
      setSubject("")
      setAttributes([])
      setGroup("")
      setDeduplication("")
      setMessageId(undefined)
      publish.reset()
    }
  }

  function changeAttribute(index: number, change: Partial<Attribute>) {
    setAttributes((list) => list.map((a, i) => (i === index ? { ...a, ...change } : a)))
  }

  function removeAttribute(index: number) {
    setAttributes((list) => list.filter((_, i) => i !== index))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setMessageId(undefined)
    // Rows without a name are left out.
    const named = attributes.filter((a) => a.name.trim() !== "")
    try {
      const output = await publish.mutateAsync({
        body,
        subject: subject.trim() || undefined,
        attributes: Object.fromEntries(named.map((a) => [a.name.trim(), a.value])),
        groupId: topic.fifo ? group.trim() : undefined,
        deduplicationId: needsDeduplication ? deduplication.trim() : undefined,
      })
      setMessageId(output.MessageId)
    } catch {
      return // shown under the form
    }
    toast.success("Published a message")
  }

  const ready =
    body !== "" &&
    (!topic.fifo || group.trim() !== "") &&
    (!needsDeduplication || deduplication.trim() !== "")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <SendIcon data-icon="inline-start" />
        Publish
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Publish a message</DialogTitle>
            <DialogDescription>
              To every subscription of this topic, in {instance} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="publish-body">Message</FieldLabel>
            <Textarea
              id="publish-body"
              autoFocus
              required
              className="min-h-24 font-mono text-xs"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="publish-subject">Subject (optional)</FieldLabel>
            <Input
              id="publish-subject"
              autoComplete="off"
              value={subject}
              onValueChange={(value) => setSubject(value)}
            />
            <FieldDescription>Email subscriptions use it as the subject line.</FieldDescription>
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Message attributes (optional)</legend>
            {attributes.map((a, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are only added at the end and removed by position
              <div key={i} className="flex items-center gap-2">
                <Input
                  aria-label={`Attribute ${i + 1} name`}
                  placeholder="Name"
                  autoComplete="off"
                  spellCheck={false}
                  value={a.name}
                  onValueChange={(value) => changeAttribute(i, { name: value })}
                />
                <Input
                  aria-label={`Attribute ${i + 1} value`}
                  placeholder="Value"
                  autoComplete="off"
                  value={a.value}
                  onValueChange={(value) => changeAttribute(i, { value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove attribute ${i + 1}`}
                  onClick={() => removeAttribute(i)}
                >
                  <XIcon />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-fit"
              onClick={() => setAttributes((list) => [...list, { name: "", value: "" }])}
            >
              <PlusIcon data-icon="inline-start" />
              Add attribute
            </Button>
          </fieldset>
          {topic.fifo && (
            <Field>
              <FieldLabel htmlFor="publish-group">Message group</FieldLabel>
              <Input
                id="publish-group"
                required
                value={group}
                onValueChange={(value) => setGroup(value)}
              />
              <FieldDescription>Messages in one group arrive in order.</FieldDescription>
            </Field>
          )}
          {needsDeduplication && (
            <Field>
              <FieldLabel htmlFor="publish-deduplication">Deduplication ID</FieldLabel>
              <Input
                id="publish-deduplication"
                required
                value={deduplication}
                onValueChange={(value) => setDeduplication(value)}
              />
              <FieldDescription>
                A second message with the same ID within 5 minutes is dropped.
              </FieldDescription>
            </Field>
          )}
          {publish.isError && <FieldError>{errorMessage(publish.error)}</FieldError>}
          {messageId && (
            <p role="status" className="text-sm">
              Published message <span className="font-mono text-xs">{messageId}</span>. Subscribed
              queues have it now.
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={!ready || publish.isPending}>
              {publish.isPending ? "Publishing…" : "Publish"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
