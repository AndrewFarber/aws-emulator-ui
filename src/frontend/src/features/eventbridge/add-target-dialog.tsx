import { PlusIcon } from "lucide-react"
import { useState } from "react"
import type { Rule } from "@/api/eventbridge/client"
import { useAddQueueTarget, useAddTarget, useAddTopicTarget } from "@/api/eventbridge/queries"
import { useFunctions } from "@/api/lambda/queries"
import { useTopics } from "@/api/sns/queries"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"

/** Where a rule's events can go, as this dialog offers them. */
const destinations = [
  { value: "sqs", label: "SQS queue" },
  { value: "sns", label: "SNS topic" },
  { value: "lambda", label: "Lambda function" },
  { value: "arn", label: "Any ARN" },
] as const

type Destination = (typeof destinations)[number]["value"]

/** FIFO queues and topics need a message group per target, which this dialog doesn't set. */
const fifoSuffix = ".fifo"

/**
 * Adds a target to a rule. A queue or a topic is picked from the instance's
 * own; anything else takes its ARN as text.
 */
export function AddTargetDialog({
  where,
  bus,
  rule,
}: {
  where: RegionParams
  bus: string
  rule: Rule
}) {
  const [open, setOpen] = useState(false)
  const [destination, setDestination] = useState<Destination>("sqs")
  const [queueUrl, setQueueUrl] = useState("")
  const [topicArn, setTopicArn] = useState("")
  const [allow, setAllow] = useState(true)
  const [arn, setArn] = useState("")
  const addQueue = useAddQueueTarget(where, bus, rule)
  const addTopic = useAddTopicTarget(where, bus, rule)
  const addArn = useAddTarget(where, bus, rule.name)
  const pending = addQueue.isPending || addTopic.isPending || addArn.isPending
  const error = addQueue.error ?? addTopic.error ?? addArn.error

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setDestination("sqs")
      setQueueUrl("")
      setTopicArn("")
      setAllow(true)
      setArn("")
      addQueue.reset()
      addTopic.reset()
      addArn.reset()
    }
  }

  const readiness: Record<Destination, boolean> = {
    sqs: queueUrl !== "",
    sns: topicArn !== "",
    lambda: arn !== "",
    arn: arn.trim() !== "",
  }
  const ready = readiness[destination]

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      if (destination === "sqs") {
        await addQueue.mutateAsync({ url: queueUrl, allowSend: allow })
      } else if (destination === "sns") {
        await addTopic.mutateAsync({ arn: topicArn, allowPublish: allow })
      } else {
        await addArn.mutateAsync(arn.trim())
      }
    } catch {
      return // shown under the form
    }
    toast.success(`Added a target to rule "${rule.name}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PlusIcon data-icon="inline-start" />
        Add target
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add a target to {rule.name}</DialogTitle>
            <DialogDescription>
              Events the rule matches go here, in {whereText(where)} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Send to</FieldLabel>
            <Select
              value={destination}
              onValueChange={(next) =>
                setDestination(destinations.find((d) => d.value === next)?.value ?? "sqs")
              }
            >
              <SelectTrigger aria-label="Send to" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {destinations.map((d) => (
                  <SelectItem key={d.value} value={d.value} label={d.label}>
                    {d.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {destination === "sqs" && (
            <QueueFields
              where={where}
              queueUrl={queueUrl}
              onQueueUrl={setQueueUrl}
              allow={allow}
              onAllow={setAllow}
            />
          )}
          {destination === "sns" && (
            <TopicFields
              where={where}
              topicArn={topicArn}
              onTopicArn={setTopicArn}
              allow={allow}
              onAllow={setAllow}
            />
          )}
          {destination === "lambda" && <FunctionField where={where} arn={arn} onArn={setArn} />}
          {destination === "arn" && (
            <Field>
              <FieldLabel htmlFor="target-arn">ARN</FieldLabel>
              <Input
                id="target-arn"
                autoComplete="off"
                spellCheck={false}
                required
                placeholder="arn:aws:lambda:us-east-1:000000000000:function:my-function"
                value={arn}
                onValueChange={(value) => setArn(value)}
              />
              <FieldDescription>
                Its permissions are up to you: EventBridge drops events the target won&apos;t
                accept.
              </FieldDescription>
            </Field>
          )}
          {error && <FieldError>{errorMessage(error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || pending}>
              {pending ? "Adding…" : "Add target"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Picks a standard queue, and whether to let the rule send to it. */
function QueueFields(props: {
  where: RegionParams
  queueUrl: string
  onQueueUrl: (url: string) => void
  allow: boolean
  onAllow: (allow: boolean) => void
}) {
  const queues = useQueues(props.where)
  const all = queues.data ?? []
  const usable = all.filter((q) => !q.name.endsWith(fifoSuffix))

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
            ? `No standard queues in ${whereText(props.where)}; create one on the SQS page.`
            : "FIFO queues need a message group, which this doesn't set, so they aren't listed."}
        </FieldDescription>
        {queues.isError && <FieldError>{errorMessage(queues.error)}</FieldError>}
      </Field>
      <div className="flex items-start gap-3 text-sm">
        <Switch
          aria-label="Let the rule send to the queue"
          checked={props.allow}
          onCheckedChange={props.onAllow}
        />
        <span>
          Let the rule send to the queue: adds a statement to the queue&apos;s policy. Without one,
          EventBridge drops the rule&apos;s events for the queue.
        </span>
      </div>
    </>
  )
}

/** Picks a standard topic, and whether to let the rule publish to it. */
function TopicFields(props: {
  where: RegionParams
  topicArn: string
  onTopicArn: (arn: string) => void
  allow: boolean
  onAllow: (allow: boolean) => void
}) {
  const topics = useTopics(props.where)
  const all = topics.data ?? []
  const usable = all.filter((t) => !t.name.endsWith(fifoSuffix))

  return (
    <>
      <Field>
        <FieldLabel>Topic</FieldLabel>
        <Select value={props.topicArn} onValueChange={(next) => props.onTopicArn(next ?? "")}>
          <SelectTrigger aria-label="Topic" className="w-full" disabled={usable.length === 0}>
            <SelectValue placeholder={topics.isPending ? "Loading topics…" : "Pick a topic"} />
          </SelectTrigger>
          <SelectContent>
            {usable.map((t) => (
              <SelectItem key={t.arn} value={t.arn} label={t.name}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription>
          {topics.isSuccess && usable.length === 0
            ? `No standard topics in ${whereText(props.where)}; create one on the SNS page.`
            : "FIFO topics need a message group, which this doesn't set, so they aren't listed."}
        </FieldDescription>
        {topics.isError && <FieldError>{errorMessage(topics.error)}</FieldError>}
      </Field>
      <div className="flex items-start gap-3 text-sm">
        <Switch
          aria-label="Let the rule publish to the topic"
          checked={props.allow}
          onCheckedChange={props.onAllow}
        />
        <span>
          Let the rule publish to the topic: adds a statement to the topic&apos;s policy. Without
          one, EventBridge drops the rule&apos;s events for the topic.
        </span>
      </div>
    </>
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
          : "The function gets the whole event as its input."}
      </FieldDescription>
      {functions.isError && <FieldError>{errorMessage(functions.error)}</FieldError>}
    </Field>
  )
}
