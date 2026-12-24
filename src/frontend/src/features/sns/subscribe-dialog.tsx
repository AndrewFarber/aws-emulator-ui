import { BellPlusIcon } from "lucide-react"
import { useState } from "react"
import { useFunctions } from "@/api/lambda/queries"
import { snsProtocols, type TopicDetails } from "@/api/sns/client"
import { useSubscribe, useSubscribeQueue } from "@/api/sns/queries"
import { useQueues } from "@/api/sqs/queries"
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
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"
import { filterPolicyProblem, filterScopes } from "../../api/sns/subscription-settings"

/** What each protocol's endpoint looks like, as a hint in the endpoint field. */
const endpointHints: Record<string, string> = {
  lambda: "arn:aws:lambda:us-east-1:000000000000:function:my-function",
  http: "http://example.com/notify",
  https: "https://example.com/notify",
  email: "someone@example.com",
  "email-json": "someone@example.com",
  sms: "+15555550100",
  application: "arn:aws:sns:us-east-1:000000000000:endpoint/…",
  firehose: "arn:aws:firehose:us-east-1:000000000000:deliverystream/my-stream",
}

/** The protocols whose subscriptions can take the bare message. */
const rawProtocols = ["sqs", "http", "https", "firehose"]

/**
 * Subscribes an endpoint to a topic, optionally with a filter policy. An SQS
 * queue or a Lambda function is picked from the instance; any other protocol
 * takes its endpoint as text.
 */
export function SubscribeDialog({ where, topic }: { where: RegionParams; topic: TopicDetails }) {
  const [open, setOpen] = useState(false)
  const [protocol, setProtocol] = useState("sqs")
  const [queueUrl, setQueueUrl] = useState("")
  const [allowSend, setAllowSend] = useState(true)
  const [raw, setRaw] = useState(false)
  const [endpoint, setEndpoint] = useState("")
  const [filterPolicy, setFilterPolicy] = useState("")
  const [filterScope, setFilterScope] = useState("MessageAttributes")
  const subscribe = useSubscribe(where, topic.arn)
  const subscribeQueue = useSubscribeQueue(where, topic.arn)
  const pending = subscribe.isPending || subscribeQueue.isPending
  const error = subscribe.error ?? subscribeQueue.error

  function onOpenChange(next: boolean) {
    if (!next && pending) return
    setOpen(next)
    if (!next) {
      setProtocol("sqs")
      setQueueUrl("")
      setAllowSend(true)
      setRaw(false)
      setEndpoint("")
      setFilterPolicy("")
      setFilterScope("MessageAttributes")
      subscribe.reset()
      subscribeQueue.reset()
    }
  }

  const isQueue = protocol === "sqs"
  const filterIssue = filterPolicyProblem(filterPolicy)
  const ready = (isQueue ? queueUrl !== "" : endpoint.trim() !== "") && !filterIssue
  const filter = filterPolicy.trim()
    ? { filterPolicy: filterPolicy.trim(), filterPolicyScope: filterScope }
    : {}

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      if (isQueue) {
        await subscribeQueue.mutateAsync({
          url: queueUrl,
          allowSend,
          rawMessageDelivery: raw,
          ...filter,
        })
      } else {
        await subscribe.mutateAsync({
          protocol,
          endpoint: endpoint.trim(),
          rawMessageDelivery: rawProtocols.includes(protocol) && raw,
          ...filter,
        })
      }
    } catch {
      return // shown under the form
    }
    toast.success(`Subscribed to ${topic.arn}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <BellPlusIcon data-icon="inline-start" />
        Subscribe
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Subscribe to this topic</DialogTitle>
            <DialogDescription>
              In {whereText(where)} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Protocol</FieldLabel>
            <Select value={protocol} onValueChange={(next) => setProtocol(next ?? "sqs")}>
              <SelectTrigger aria-label="Protocol" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {snsProtocols.map((p) => (
                  <SelectItem key={p} value={p} label={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {isQueue ? (
            <QueueFields
              where={where}
              fifo={topic.fifo}
              queueUrl={queueUrl}
              onQueueUrl={setQueueUrl}
              allowSend={allowSend}
              onAllowSend={setAllowSend}
              raw={raw}
              onRaw={setRaw}
            />
          ) : protocol === "lambda" ? (
            <FunctionField where={where} arn={endpoint} onArn={setEndpoint} />
          ) : (
            <Field>
              <FieldLabel htmlFor="subscription-endpoint">Endpoint</FieldLabel>
              <Input
                id="subscription-endpoint"
                autoComplete="off"
                spellCheck={false}
                required
                placeholder={endpointHints[protocol]}
                value={endpoint}
                onValueChange={(value) => setEndpoint(value)}
              />
              <FieldDescription>
                HTTP, HTTPS and email subscriptions stay pending here: this instance sends no
                confirmation request, so they never get messages.
              </FieldDescription>
            </Field>
          )}
          {!isQueue && rawProtocols.includes(protocol) && (
            <div className="flex items-start gap-3 text-sm">
              <Switch aria-label="Raw message delivery" checked={raw} onCheckedChange={setRaw} />
              <span>Raw message delivery: the bare message, without SNS&apos;s JSON</span>
            </div>
          )}
          <Field data-invalid={filterIssue ? true : undefined}>
            <FieldLabel htmlFor="subscription-filter">Filter policy (optional)</FieldLabel>
            <Textarea
              id="subscription-filter"
              spellCheck={false}
              className="min-h-16 font-mono text-xs"
              placeholder='{"kind": ["paid"]}'
              value={filterPolicy}
              onChange={(e) => setFilterPolicy(e.target.value)}
              aria-invalid={filterIssue ? true : undefined}
            />
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Reads the message&apos;s</span>
              <Select
                value={filterScope}
                onValueChange={(next) => setFilterScope(next ?? "MessageAttributes")}
              >
                <SelectTrigger aria-label="Filter policy scope" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {filterScopes.map((scope) => (
                    <SelectItem key={scope.value} value={scope.value} label={scope.label}>
                      {scope.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <FieldDescription>
              {filterIssue ??
                "Only messages it matches reach the endpoint. Leave empty for every message."}
            </FieldDescription>
          </Field>
          {error && <FieldError>{errorMessage(error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || pending}>
              {pending ? "Subscribing…" : "Subscribe"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Picks one of the instance's Lambda functions, by its ARN. */
function FunctionField({
  where,
  arn,
  onArn,
}: {
  where: RegionParams
  arn: string
  onArn: (arn: string) => void
}) {
  const functions = useFunctions(where)
  const all = functions.data ?? []
  return (
    <Field>
      <FieldLabel>Function</FieldLabel>
      <Select
        value={arn || null}
        placeholder="Pick a function"
        onValueChange={(next) => onArn((next as string | null) ?? "")}
      >
        <SelectTrigger aria-label="Function" className="w-full" disabled={all.length === 0}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {all.map((fn) => (
            <SelectItem key={fn.arn} value={fn.arn} label={fn.name}>
              {fn.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>
        {functions.isSuccess && all.length === 0
          ? `No functions in ${whereText(where)}; create one on the Lambda page.`
          : "A Lambda subscription is confirmed at once."}
      </FieldDescription>
      {functions.isError && <FieldError>{errorMessage(functions.error)}</FieldError>}
    </Field>
  )
}

/** Picks a queue; a standard topic can't deliver to a FIFO queue, so those aren't offered. */
function QueueFields(props: {
  where: RegionParams
  fifo: boolean
  queueUrl: string
  onQueueUrl: (url: string) => void
  allowSend: boolean
  onAllowSend: (allow: boolean) => void
  raw: boolean
  onRaw: (raw: boolean) => void
}) {
  const queues = useQueues(props.where)
  const all = queues.data ?? []
  const usable = props.fifo ? all : all.filter((q) => !q.name.endsWith(".fifo"))

  return (
    <>
      <Field>
        <FieldLabel>Queue</FieldLabel>
        <Select value={props.queueUrl} onValueChange={(next) => props.onQueueUrl(next ?? "")}>
          <SelectTrigger aria-label="Queue" className="w-full" disabled={usable.length === 0}>
            <SelectValue placeholder={queues.isPending ? "Loading queues…" : "Pick a queue"} />
          </SelectTrigger>
          <SelectContent>
            {usable.map((q) => (
              <SelectItem key={q.url} value={q.url} label={q.name}>
                {q.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription>
          {queues.isSuccess && usable.length === 0
            ? `No ${props.fifo ? "" : "standard "}queues in ${whereText(props.where)}; create one on the SQS page.`
            : props.fifo
              ? "A FIFO queue keeps the topic's order; a standard queue doesn't."
              : "A standard topic can't deliver to FIFO queues, so they aren't listed."}
        </FieldDescription>
        {queues.isError && <FieldError>{errorMessage(queues.error)}</FieldError>}
      </Field>
      <div className="flex items-start gap-3 text-sm">
        <Switch
          aria-label="Let the topic send to the queue"
          checked={props.allowSend}
          onCheckedChange={props.onAllowSend}
        />
        <span>
          Let the topic send to the queue: adds a statement to the queue&apos;s policy. Without one,
          SNS withholds the topic&apos;s messages.
        </span>
      </div>
      <div className="flex items-start gap-3 text-sm">
        <Switch
          aria-label="Raw message delivery"
          checked={props.raw}
          onCheckedChange={props.onRaw}
        />
        <span>Raw message delivery: the queue gets the bare message, without SNS&apos;s JSON</span>
      </div>
    </>
  )
}
