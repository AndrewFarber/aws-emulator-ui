import { BellPlusIcon } from "lucide-react"
import { useState } from "react"

import { snsProtocols, type TopicDetails } from "@/api/sns/client"
import { useSubscribe, useSubscribeQueue } from "@/api/sns/queries"
import { useQueues } from "@/api/sqs/queries"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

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

/**
 * Subscribes an endpoint to a topic. An SQS queue is picked from the
 * instance's queues; any other protocol takes its endpoint as text.
 */
export function SubscribeDialog({ instance, topic }: { instance: string; topic: TopicDetails }) {
  const [open, setOpen] = useState(false)
  const [protocol, setProtocol] = useState("sqs")
  const [queueUrl, setQueueUrl] = useState("")
  const [allowSend, setAllowSend] = useState(true)
  const [raw, setRaw] = useState(false)
  const [endpoint, setEndpoint] = useState("")
  const subscribe = useSubscribe(instance, topic.arn)
  const subscribeQueue = useSubscribeQueue(instance, topic.arn)
  const pending = subscribe.isPending || subscribeQueue.isPending
  const error = subscribe.error ?? subscribeQueue.error

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setProtocol("sqs")
      setQueueUrl("")
      setAllowSend(true)
      setRaw(false)
      setEndpoint("")
      subscribe.reset()
      subscribeQueue.reset()
    }
  }

  const isQueue = protocol === "sqs"
  const ready = isQueue ? queueUrl !== "" : endpoint.trim() !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      if (isQueue) {
        await subscribeQueue.mutateAsync({ url: queueUrl, allowSend, rawMessageDelivery: raw })
      } else {
        await subscribe.mutateAsync({ protocol, endpoint: endpoint.trim() })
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
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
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
              instance={instance}
              fifo={topic.fifo}
              queueUrl={queueUrl}
              onQueueUrl={setQueueUrl}
              allowSend={allowSend}
              onAllowSend={setAllowSend}
              raw={raw}
              onRaw={setRaw}
            />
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
                Most protocols stay pending until the endpoint confirms the subscription.
              </FieldDescription>
            </Field>
          )}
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

/** Picks a queue; a standard topic can't deliver to a FIFO queue, so those aren't offered. */
function QueueFields(props: {
  instance: string
  fifo: boolean
  queueUrl: string
  onQueueUrl: (url: string) => void
  allowSend: boolean
  onAllowSend: (allow: boolean) => void
  raw: boolean
  onRaw: (raw: boolean) => void
}) {
  const queues = useQueues(props.instance)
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
            ? `No ${props.fifo ? "" : "standard "}queues in ${props.instance}; create one on the SQS page.`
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
