import { useNavigate, useParams } from "@tanstack/react-router"
import { PencilIcon, UnplugIcon, UsersIcon } from "lucide-react"
import { useState } from "react"

import {
  pendingConfirmation,
  type Subscription,
  type TopicDetails,
  topicName,
} from "@/api/sns/client"
import {
  useSaveTopicTags,
  useSetTopicAttribute,
  useSubscriptionSettings,
  useSubscriptions,
  useTopic,
  useTopicTags,
  useUnsubscribe,
} from "@/api/sns/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { type Pair, pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { PublishDialog } from "./publish-dialog"
import { SubscribeDialog } from "./subscribe-dialog"
import { EditSubscriptionDialog } from "./subscription-dialog"
import { formattedPolicy } from "./subscription-settings"

/** One topic: its settings, its subscriptions, subscribing and publishing, its tags. */
export function TopicPage() {
  const instance = useHealthyInstance()
  const { topic } = useParams({ from: "/sns/topics/$topic" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="topic-title">
      <PageBreadcrumb
        crumbs={[{ label: "SNS", onOpen: () => navigate({ to: "/sns/topics" }) }, { label: topic }]}
      />
      {instance ? (
        <TopicView instance={instance} topic={topic} />
      ) : (
        <h1 id="topic-title" className="font-heading text-lg font-medium">
          {topic}
        </h1>
      )}
    </section>
  )
}

function TopicView({ instance, topic }: { instance: string; topic: string }) {
  const details = useTopic(instance, topic)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open topic {topic}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const { arn } = details.data
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="topic-title" className="font-heading text-lg font-medium">
            {topic}
          </h1>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{arn}</p>
            <CopyButton text={arn} what="topic's ARN" />
          </div>
        </div>
        <div className="flex gap-2">
          <PublishDialog instance={instance} topic={details.data} />
          <SubscribeDialog instance={instance} topic={details.data} />
        </div>
      </div>
      <Settings instance={instance} details={details.data} />
      <Subscriptions instance={instance} arn={arn} />
      <AccessPolicy instance={instance} details={details.data} />
      <Tags instance={instance} arn={arn} />
    </div>
  )
}

/** The topic's settings and counts; display name and tracing are editable. */
function Settings({ instance, details }: { instance: string; details: TopicDetails }) {
  const type = details.fifo
    ? `FIFO, ${details.contentBasedDeduplication ? "deduplicated by content" : "deduplicated by each message's ID"}`
    : "Standard"
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: "Type", value: type },
    {
      label: "Display name",
      value: (
        <span className="inline-flex items-center gap-1">
          {details.displayName || "—"}
          <EditDisplayNameDialog instance={instance} details={details} />
        </span>
      ),
    },
    { label: "Tracing", value: <TracingSelect instance={instance} details={details} /> },
    { label: "KMS key", value: details.kmsKeyId ?? "None: not encrypted" },
    { label: "Owner", value: details.owner || "—" },
    { label: "Subscriptions", value: `${details.confirmed} confirmed, ${details.pending} pending` },
  ]
  return (
    <section aria-labelledby="topic-settings-title" className="flex flex-col gap-3">
      <h2 id="topic-settings-title" className="font-heading font-medium">
        Settings
      </h2>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
      </dl>
      {details.deliveryPolicy && (
        <details className="text-sm">
          <summary className="cursor-pointer">Delivery policy in effect</summary>
          <pre className="mt-2 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
            {formattedPolicy(details.deliveryPolicy)}
          </pre>
        </details>
      )}
    </section>
  )
}

function EditDisplayNameDialog({ instance, details }: { instance: string; details: TopicDetails }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const set = useSetTopicAttribute(instance, details.arn)

  function onOpenChange(next: boolean) {
    if (!next && set.isPending) return
    setOpen(next)
    if (next) setName(details.displayName)
    else set.reset()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await set.mutateAsync({ name: "DisplayName", value: name.trim() })
    } catch {
      return // shown under the form
    }
    toast.success("Saved the display name")
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="Edit the display name" />}
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Display name</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="topic-display-name">Display name</FieldLabel>
            <Input
              id="topic-display-name"
              autoFocus
              autoComplete="off"
              value={name}
              onValueChange={(value) => setName(value)}
            />
            <FieldDescription>
              SMS messages start with it; email shows it as the sender.
            </FieldDescription>
          </Field>
          {set.isError && <FieldError>{errorMessage(set.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={set.isPending}>
              {set.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** X-Ray tracing: PassThrough or Active, saved when picked. */
function TracingSelect({ instance, details }: { instance: string; details: TopicDetails }) {
  const set = useSetTopicAttribute(instance, details.arn)
  async function onChange(next: string | null) {
    if (!next || next === details.tracing) return
    try {
      await set.mutateAsync({ name: "TracingConfig", value: next })
    } catch (err) {
      toast.error("Couldn't change tracing", { description: errorMessage(err) })
      return
    }
    toast.success(`Tracing is ${next}`)
  }
  return (
    <Select value={details.tracing} onValueChange={(next) => void onChange(next as string | null)}>
      <SelectTrigger aria-label="Tracing" size="sm" className="w-36" disabled={set.isPending}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="PassThrough" label="PassThrough">
          PassThrough
        </SelectItem>
        <SelectItem value="Active" label="Active">
          Active
        </SelectItem>
      </SelectContent>
    </Select>
  )
}

function Subscriptions({ instance, arn }: { instance: string; arn: string }) {
  const subscriptions = useSubscriptions(instance, arn)

  let body: React.ReactNode
  if (subscriptions.isPending) {
    body = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  } else if (subscriptions.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list subscriptions</AlertTitle>
        <AlertDescription>{errorMessage(subscriptions.error)}</AlertDescription>
      </Alert>
    )
  } else if (subscriptions.data.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UsersIcon />
          </EmptyMedia>
          <EmptyTitle>No subscriptions yet</EmptyTitle>
          <EmptyDescription>
            Subscribe an SQS queue, then publish: the message shows up in the queue.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = (
      <Table aria-labelledby="topic-subscriptions-title">
        <TableHeader>
          <TableRow>
            <TableHead>Protocol</TableHead>
            <TableHead>Endpoint</TableHead>
            <TableHead>Filter policy</TableHead>
            <TableHead>Raw</TableHead>
            <TableHead>Dead-letter queue</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-20">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {/* A pending subscription's ARN isn't unique; its protocol and endpoint are. */}
          {subscriptions.data.map((s) => (
            <SubscriptionRow
              key={`${s.protocol} ${s.endpoint}`}
              instance={instance}
              subscription={s}
            />
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="topic-subscriptions-title" className="flex flex-col gap-3">
      <h2 id="topic-subscriptions-title" className="font-heading font-medium">
        Subscriptions
      </h2>
      {body}
    </section>
  )
}

/** One subscription, with its settings read from GetSubscriptionAttributes. */
function SubscriptionRow({
  instance,
  subscription,
}: {
  instance: string
  subscription: Subscription
}) {
  const pending = subscription.arn === pendingConfirmation
  const settings = useSubscriptionSettings(instance, subscription.arn, !pending)
  const data = settings.data
  return (
    <TableRow>
      <TableCell>{subscription.protocol}</TableCell>
      <TableCell>
        <Endpoint subscription={subscription} />
      </TableCell>
      <TableCell className="max-w-56 font-mono text-xs">
        {data?.filterPolicy ? (
          <details>
            <summary className="cursor-pointer truncate">
              {data.filterPolicyScope === "MessageBody" ? "body: " : ""}
              {data.filterPolicy}
            </summary>
            <pre className="mt-2 rounded-md bg-muted/40 p-2 whitespace-pre-wrap">
              {formattedPolicy(data.filterPolicy)}
            </pre>
          </details>
        ) : (
          <span className="text-muted-foreground">{data ? "every message" : "—"}</span>
        )}
      </TableCell>
      <TableCell>{data ? (data.rawMessageDelivery ? "on" : "off") : "—"}</TableCell>
      <TableCell className="font-mono text-xs">
        {data?.deadLetterArn ? topicName(data.deadLetterArn) : "—"}
      </TableCell>
      <TableCell>
        {pending ? (
          <Badge
            variant="outline"
            title="This instance sends no confirmation request, so it stays pending"
          >
            Pending
          </Badge>
        ) : (
          <Badge variant="secondary">Confirmed</Badge>
        )}
      </TableCell>
      <TableCell>
        {!pending && data && (
          <div className="flex justify-end">
            <EditSubscriptionDialog
              instance={instance}
              subscription={subscription}
              settings={data}
            />
            <UnsubscribeButton instance={instance} subscription={subscription} />
          </div>
        )}
      </TableCell>
    </TableRow>
  )
}

/** An SQS endpoint opens its queue, a Lambda endpoint its function. */
function Endpoint({ subscription }: { subscription: Subscription }) {
  const navigate = useNavigate()
  if (subscription.protocol === "sqs") {
    const queue = topicName(subscription.endpoint)
    return (
      <Button
        variant="link"
        className="h-auto px-0 font-mono text-xs"
        title={subscription.endpoint}
        onClick={() => navigate({ to: "/sqs/$queue", params: { queue } })}
      >
        {queue}
      </Button>
    )
  }
  if (subscription.protocol === "lambda") {
    const name = topicName(subscription.endpoint)
    return (
      <Button
        variant="link"
        className="h-auto px-0 font-mono text-xs"
        title={subscription.endpoint}
        onClick={() => navigate({ to: "/lambda/$fn", params: { fn: name } })}
      >
        {name}
      </Button>
    )
  }
  return <span className="font-mono text-xs break-all">{subscription.endpoint}</span>
}

function UnsubscribeButton({
  instance,
  subscription,
}: {
  instance: string
  subscription: Subscription
}) {
  const unsubscribe = useUnsubscribe(instance)
  const what = `${subscription.protocol} subscription for ${subscription.endpoint}`
  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Unsubscribe ${what}`} />}
      title={`Unsubscribe ${subscription.endpoint}?`}
      description="The endpoint stops receiving this topic's messages."
      confirmLabel="Unsubscribe"
      agentConfirm={`Deletes the ${what}`}
      done={`Unsubscribed ${subscription.endpoint}`}
      failed={`Couldn't unsubscribe ${subscription.endpoint}`}
      onConfirm={() => unsubscribe.mutateAsync(subscription.arn)}
    >
      <UnplugIcon />
    </ConfirmButton>
  )
}

/** Who may publish and subscribe: the topic's Policy, edited as JSON. */
function AccessPolicy({ instance, details }: { instance: string; details: TopicDetails }) {
  const [editing, setEditing] = useState<string>()
  const set = useSetTopicAttribute(instance, details.arn)
  let problem: string | undefined
  if (editing !== undefined) {
    try {
      JSON.parse(editing)
    } catch {
      problem = "Not valid JSON."
    }
  }

  async function save() {
    if (editing === undefined) return
    try {
      await set.mutateAsync({ name: "Policy", value: editing })
    } catch {
      return // shown below
    }
    toast.success("Saved the access policy")
    setEditing(undefined)
  }

  return (
    <section aria-labelledby="topic-policy-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="topic-policy-title" className="font-heading font-medium">
          Access policy
        </h2>
        {editing === undefined ? (
          <Button variant="outline" onClick={() => setEditing(formattedPolicy(details.policy))}>
            <PencilIcon data-icon="inline-start" />
            Edit
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditing(undefined)}>
              Cancel
            </Button>
            <Button disabled={problem !== undefined || set.isPending} onClick={() => void save()}>
              {set.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Who may publish to the topic and subscribe to it: EventBridge, S3 and CloudWatch alarms need
        a statement here.
      </p>
      {editing === undefined ? (
        <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
          {details.policy ? formattedPolicy(details.policy) : "—"}
        </pre>
      ) : (
        <Field data-invalid={problem ? true : undefined}>
          <FieldLabel htmlFor="topic-policy" className="sr-only">
            Access policy
          </FieldLabel>
          <Textarea
            id="topic-policy"
            spellCheck={false}
            className="min-h-48 font-mono text-xs"
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
            aria-invalid={problem ? true : undefined}
          />
          {(problem || set.isError) && (
            <FieldError>{problem ?? errorMessage(set.error)}</FieldError>
          )}
        </Field>
      )}
    </section>
  )
}

function Tags({ instance, arn }: { instance: string; arn: string }) {
  const tags = useTopicTags(instance, arn)
  const save = useSaveTopicTags(instance, arn)
  const [editing, setEditing] = useState<Pair[]>()
  const problem = editing && editing.length > 0 ? pairsProblem(editing) : undefined

  async function onSave() {
    if (!editing || !tags.data) return
    try {
      await save.mutateAsync({ saved: tags.data, next: editing })
    } catch (err) {
      toast.error("Couldn't save the tags", { description: errorMessage(err) })
      return
    }
    toast.success("Saved the tags")
    setEditing(undefined)
  }

  return (
    <section aria-labelledby="topic-tags-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="topic-tags-title" className="font-heading font-medium">
          Tags
        </h2>
        {editing === undefined ? (
          <Button variant="outline" disabled={!tags.data} onClick={() => setEditing(tags.data)}>
            <PencilIcon data-icon="inline-start" />
            Edit tags
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditing(undefined)}>
              Cancel
            </Button>
            <Button
              disabled={problem !== undefined || save.isPending}
              onClick={() => void onSave()}
            >
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        )}
      </div>
      {tags.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't list tags</AlertTitle>
          <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
        </Alert>
      )}
      {editing !== undefined ? (
        <>
          <PairsEditor pairs={editing} onChange={setEditing} what="tag" />
          {problem && <p className="text-sm text-destructive">{problem}</p>}
        </>
      ) : tags.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tags.</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          {tags.data?.map((tag) => (
            <div key={tag.key} className="contents">
              <dt className="font-mono text-xs">{tag.key}</dt>
              <dd className="font-mono text-xs break-all">{tag.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
