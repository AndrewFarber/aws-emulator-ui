import { PencilIcon } from "lucide-react"
import { useState } from "react"

import { type Subscription, type SubscriptionSettings, topicName } from "@/api/sns/client"
import { useEditSubscription } from "@/api/sns/queries"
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
import { filterPolicyProblem, filterScopes, formattedPolicy } from "./subscription-settings"

/** Changes a subscription's filter policy, raw delivery and dead-letter queue. */
export function EditSubscriptionDialog({
  instance,
  subscription,
  settings,
}: {
  instance: string
  subscription: Subscription
  settings: SubscriptionSettings
}) {
  const [open, setOpen] = useState(false)
  const [filterPolicy, setFilterPolicy] = useState("")
  const [scope, setScope] = useState("MessageAttributes")
  const [raw, setRaw] = useState(false)
  const [deadLetterUrl, setDeadLetterUrl] = useState("")
  const edit = useEditSubscription(instance, subscription.arn)
  const queues = useQueues(instance)
  const name =
    subscription.protocol === "sqs" ? topicName(subscription.endpoint) : subscription.endpoint

  function onOpenChange(next: boolean) {
    if (!next && edit.isPending) return
    setOpen(next)
    if (next) {
      setFilterPolicy(settings.filterPolicy ? formattedPolicy(settings.filterPolicy) : "")
      setScope(settings.filterPolicyScope)
      setRaw(settings.rawMessageDelivery)
      setDeadLetterUrl("")
    } else {
      edit.reset()
    }
  }

  const problem = filterPolicyProblem(filterPolicy)
  const currentQueue = settings.deadLetterArn ? topicName(settings.deadLetterArn) : undefined

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    // A policy saved as it was formatted here is the same policy; compare without the spaces.
    const unchanged =
      settings.filterPolicy !== undefined &&
      filterPolicy.trim() !== "" &&
      JSON.stringify(JSON.parse(filterPolicy)) === JSON.stringify(JSON.parse(settings.filterPolicy))
    try {
      await edit.mutateAsync({
        edit: {
          filterPolicy: unchanged ? (settings.filterPolicy ?? "") : filterPolicy.trim(),
          filterPolicyScope: scope,
          rawMessageDelivery: raw,
          deadLetterQueueUrl: deadLetterUrl || undefined,
        },
        current: settings,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Saved the subscription for ${name}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`Edit the subscription for ${name}`} />
        }
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit the subscription for {name}</DialogTitle>
            <DialogDescription>
              {subscription.protocol} ·{" "}
              <span className="font-mono text-xs">{subscription.arn}</span>
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="edit-filter-policy">Filter policy</FieldLabel>
            <Textarea
              id="edit-filter-policy"
              spellCheck={false}
              className="min-h-28 font-mono text-xs"
              placeholder='{"kind": ["paid"]}'
              value={filterPolicy}
              onChange={(e) => setFilterPolicy(e.target.value)}
              aria-invalid={problem ? true : undefined}
            />
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Reads the message&apos;s</span>
              <Select value={scope} onValueChange={(next) => setScope(next ?? "MessageAttributes")}>
                <SelectTrigger aria-label="Filter policy scope" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {filterScopes.map((s) => (
                    <SelectItem key={s.value} value={s.value} label={s.label}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <FieldDescription>
              {problem ?? "Empty removes the filter: the endpoint gets every message."}
            </FieldDescription>
          </Field>
          <div className="flex items-start gap-3 text-sm">
            <Switch aria-label="Raw message delivery" checked={raw} onCheckedChange={setRaw} />
            <span>Raw message delivery: the bare message, without SNS&apos;s JSON</span>
          </div>
          <Field>
            <FieldLabel>Dead-letter queue</FieldLabel>
            <Select
              value={deadLetterUrl || null}
              placeholder={currentQueue ? `${currentQueue} (keep)` : "None (pick one to set it)"}
              onValueChange={(next) => setDeadLetterUrl((next as string | null) ?? "")}
            >
              <SelectTrigger aria-label="Dead-letter queue" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(queues.data ?? []).map((q) => (
                  <SelectItem key={q.url} value={q.url} label={q.name}>
                    {q.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>
              Where messages SNS can&apos;t deliver go. This instance can change it, not remove it.
            </FieldDescription>
          </Field>
          {edit.isError && <FieldError>{errorMessage(edit.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || edit.isPending}>
              {edit.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
