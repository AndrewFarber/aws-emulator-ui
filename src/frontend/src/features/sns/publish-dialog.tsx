import { useNavigate } from "@tanstack/react-router"
import { PlusIcon, SendIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { type AttributeRow, type AttributeType, attributeTypes } from "@/api/sns/attributes"
import { pendingConfirmation, type Subscription, type TopicDetails } from "@/api/sns/client"
import { usePublish, useSubscriptionSettings, useSubscriptions } from "@/api/sns/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { arnName } from "@/lib/arn"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"
import { filterOutcome, type PublishedAttribute } from "./filter-policy"
import {
  attributeProblem,
  formattedBody,
  messageFor,
  perProtocolProblem,
  publishedAttributes,
} from "./message"

/** A message SNS accepted, as it was sent, to say where it went. */
type Published = {
  messageId: string
  body: string
  perProtocol: boolean
  attributes: Record<string, PublishedAttribute>
}

/**
 * Publishes one message to every subscription of a topic, then says where it
 * went: each subscription's filter policy checked against it. The form keeps
 * the last message, so it can be sent again. A FIFO topic needs a message
 * group, and a deduplication ID unless it deduplicates by content.
 */
export function PublishDialog({ where, topic }: { where: RegionParams; topic: TopicDetails }) {
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState("")
  const [perProtocol, setPerProtocol] = useState(false)
  const [subject, setSubject] = useState("")
  const [attributes, setAttributes] = useState<AttributeRow[]>([])
  const [group, setGroup] = useState("")
  const [deduplication, setDeduplication] = useState("")
  const [published, setPublished] = useState<Published>()
  const publish = usePublish(where, topic.arn)

  const needsDeduplication = topic.fifo && !topic.contentBasedDeduplication

  function onOpenChange(next: boolean) {
    if (!next && publish.isPending) return
    setOpen(next)
    // The message stays, to publish again; only the last result goes.
    if (!next) {
      setPublished(undefined)
      publish.reset()
    }
  }

  function changeAttribute(index: number, change: Partial<AttributeRow>) {
    setAttributes((list) => list.map((a, i) => (i === index ? { ...a, ...change } : a)))
  }

  const attributeIssue = attributes.map(attributeProblem).find((problem) => problem !== undefined)
  const bodyIssue = perProtocol && body !== "" ? perProtocolProblem(body) : undefined
  const formatted = formattedBody(body)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setPublished(undefined)
    try {
      const output = await publish.mutateAsync({
        body,
        perProtocol,
        subject: subject.trim() || undefined,
        attributes,
        groupId: topic.fifo ? group.trim() : undefined,
        deduplicationId: needsDeduplication ? deduplication.trim() : undefined,
      })
      setPublished({
        messageId: output.MessageId ?? "",
        body,
        perProtocol,
        attributes: publishedAttributes(attributes),
      })
    } catch {
      return // shown under the form
    }
    toast.success("Published a message")
  }

  const ready =
    body !== "" &&
    !attributeIssue &&
    !bodyIssue &&
    (!topic.fifo || group.trim() !== "") &&
    (!needsDeduplication || deduplication.trim() !== "")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <SendIcon data-icon="inline-start" />
        Publish
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Publish a message</DialogTitle>
            <DialogDescription>
              To every subscription of this topic, in {whereText(where)} only; nothing reaches real
              AWS.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={bodyIssue ? true : undefined}>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="publish-body">Message</FieldLabel>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!formatted || formatted === body}
                onClick={() => formatted && setBody(formatted)}
              >
                Format JSON
              </Button>
            </div>
            <Textarea
              id="publish-body"
              autoFocus
              required
              spellCheck={false}
              className="min-h-24 font-mono text-xs"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              aria-invalid={bodyIssue ? true : undefined}
            />
            {bodyIssue && <FieldError>{bodyIssue}</FieldError>}
          </Field>
          <div className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="A message per protocol"
              checked={perProtocol}
              onCheckedChange={setPerProtocol}
            />
            <span>
              A message per protocol: the body is a JSON object with a &quot;default&quot; message,
              and one per protocol (&quot;sqs&quot;, &quot;lambda&quot;, …) to send it instead.
            </span>
          </div>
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
                <Select
                  value={a.type}
                  onValueChange={(next) => changeAttribute(i, { type: next as AttributeType })}
                >
                  <SelectTrigger aria-label={`Attribute ${i + 1} type`} className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {attributeTypes.map((type) => (
                      <SelectItem key={type} value={type} label={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  aria-label={`Attribute ${i + 1} value`}
                  placeholder={a.type === "String.Array" ? '["a", "b"]' : "Value"}
                  autoComplete="off"
                  spellCheck={false}
                  value={a.value}
                  onValueChange={(value) => changeAttribute(i, { value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove attribute ${i + 1}`}
                  onClick={() => setAttributes((list) => list.filter((_, j) => j !== i))}
                >
                  <XIcon />
                </Button>
              </div>
            ))}
            {attributeIssue && <FieldError>{attributeIssue}</FieldError>}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-fit"
              onClick={() =>
                setAttributes((list) => [...list, { name: "", type: "String", value: "" }])
              }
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
          {published && <Delivery where={where} topic={topic} published={published} />}
          <DialogFooter>
            <Button type="submit" disabled={!ready || publish.isPending}>
              {publish.isPending ? "Publishing…" : published ? "Publish again" : "Publish"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Where a published message went: one line per subscription. */
function Delivery({
  where,
  topic,
  published,
}: {
  where: RegionParams
  topic: TopicDetails
  published: Published
}) {
  const subscriptions = useSubscriptions(where, topic.arn)
  return (
    <section role="status" aria-label="Where it went" className="flex flex-col gap-2 text-sm">
      <p>
        Published message <span className="font-mono text-xs">{published.messageId}</span>.
      </p>
      {subscriptions.data?.length === 0 && (
        <p className="text-muted-foreground">The topic has no subscriptions: nobody got it.</p>
      )}
      {subscriptions.data && subscriptions.data.length > 0 && (
        <ul className="flex flex-col gap-1">
          {subscriptions.data.map((s) => (
            <DeliveryLine
              key={`${s.protocol} ${s.endpoint}`}
              where={where}
              subscription={s}
              published={published}
            />
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        From each subscription&apos;s filter policy, checked here as SNS checks it.
      </p>
    </section>
  )
}

function DeliveryLine({
  where,
  subscription,
  published,
}: {
  where: RegionParams
  subscription: Subscription
  published: Published
}) {
  const navigate = useNavigate()
  const pending = subscription.arn === pendingConfirmation
  const settings = useSubscriptionSettings(where, subscription.arn, !pending)
  const queue = subscription.protocol === "sqs" ? arnName(subscription.endpoint) : undefined
  const name = queue ?? subscription.endpoint

  let outcome: React.ReactNode
  if (pending) {
    outcome = "pending confirmation: never delivered"
  } else if (!settings.data) {
    outcome = settings.isError ? "couldn't read its filter policy" : "…"
  } else {
    const result = filterOutcome(settings.data.filterPolicy, settings.data.filterPolicyScope, {
      body: messageFor(published.body, published.perProtocol, subscription.protocol),
      attributes: published.attributes,
    })
    if (result.kind === "no-match") outcome = `filtered out: ${result.reason}`
    else if (result.kind === "unknown") outcome = `can't tell: ${result.reason}`
    else if (queue) {
      outcome = (
        <>
          delivered to the queue:{" "}
          <Button
            type="button"
            variant="link"
            className="h-auto px-0"
            onClick={() => navigate({ to: "/sqs/$queue", params: { queue } })}
          >
            open it
          </Button>
        </>
      )
    } else outcome = "sent to the endpoint"
  }

  return (
    <li className="flex flex-wrap items-center gap-x-2">
      <span className="font-mono text-xs">{name}</span>
      <span className="text-xs text-muted-foreground">({subscription.protocol})</span>
      <span>{outcome}</span>
    </li>
  )
}
