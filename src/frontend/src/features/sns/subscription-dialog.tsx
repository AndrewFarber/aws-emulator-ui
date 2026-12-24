import { PencilIcon } from "lucide-react"
import { useState } from "react"
import type { Subscription, SubscriptionSettings } from "@/api/sns/client"
import { useEditSubscription } from "@/api/sns/queries"
import { useQueues } from "@/api/sqs/queries"
import type { RegionParams } from "@/api/types"
import { useFormDialog } from "@/components/form-dialog"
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
import { arnName } from "@/lib/arn"
import { errorMessage } from "@/lib/format"
import {
  filterPolicyProblem,
  filterScopes,
  formattedPolicy,
} from "../../api/sns/subscription-settings"

/** Changes a subscription's filter policy, raw delivery and dead-letter queue. */
export function EditSubscriptionDialog({
  where,
  subscription,
  settings,
}: {
  where: RegionParams
  subscription: Subscription
  settings: SubscriptionSettings
}) {
  const [filterPolicy, setFilterPolicy] = useState("")
  const [scope, setScope] = useState("MessageAttributes")
  const [raw, setRaw] = useState(false)
  const [deadLetterUrl, setDeadLetterUrl] = useState("")
  const edit = useEditSubscription(where, subscription.arn)
  const queues = useQueues(where)
  const name =
    subscription.protocol === "sqs" ? arnName(subscription.endpoint) : subscription.endpoint

  const dialog = useFormDialog({
    mutation: edit,
    onOpen: () => {
      setFilterPolicy(settings.filterPolicy ? formattedPolicy(settings.filterPolicy) : "")
      setScope(settings.filterPolicyScope)
      setRaw(settings.rawMessageDelivery)
      setDeadLetterUrl("")
    },
    holdWhilePending: true,
  })

  const problem = filterPolicyProblem(filterPolicy)
  const currentQueue = settings.deadLetterArn ? arnName(settings.deadLetterArn) : undefined

  async function save() {
    // A policy saved as it was formatted here is the same policy; compare without the spaces.
    const unchanged =
      settings.filterPolicy !== undefined &&
      filterPolicy.trim() !== "" &&
      JSON.stringify(JSON.parse(filterPolicy)) === JSON.stringify(JSON.parse(settings.filterPolicy))
    await edit.mutateAsync({
      edit: {
        filterPolicy: unchanged ? (settings.filterPolicy ?? "") : filterPolicy.trim(),
        filterPolicyScope: scope,
        rawMessageDelivery: raw,
        deadLetterQueueUrl: deadLetterUrl || undefined,
      },
      current: settings,
    })
    toast.success(`Saved the subscription for ${name}`)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`Edit the subscription for ${name}`} />
        }
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={dialog.submit(save)} className="grid gap-4">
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
