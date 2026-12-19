import { useQuery } from "@tanstack/react-query"
import { SendIcon } from "lucide-react"
import { useState } from "react"
import type { PutEventsEntry } from "@/api/eventbridge/client"
import { eventBridge, type Rule } from "@/api/eventbridge/client"
import { usePutEvent, useRules, useRuleTargets } from "@/api/eventbridge/queries"
import { useCallerIdentity } from "@/api/sts/queries"
import { useInstanceChoice } from "@/components/instance-provider"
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
import { type DraftEvent, envelope } from "./events"
import { jsonObjectError } from "./json"

/** A first event that the default rule pattern, {"source": ["my.app"]}, matches. */
const defaultSource = "my.app"
const defaultDetailType = "Order placed"
const defaultDetail = '{"orderId": "1234"}'

/** What PutEvents said about the event: how many failed, and each entry's ID or error. */
type Outcome = { failedCount: number; entries: PutEventsEntry[] }

/**
 * Puts one event on a bus, then shows what PutEvents returned. Rules whose
 * pattern matches it send it to their targets.
 */
export function PutEventsDialog({ instance, bus }: { instance: string; bus: string }) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState(defaultSource)
  const [detailType, setDetailType] = useState(defaultDetailType)
  const [detail, setDetail] = useState(defaultDetail)
  const [outcome, setOutcome] = useState<Outcome | undefined>(undefined)
  const putEvent = usePutEvent(instance, bus)

  const detailError = jsonObjectError(detail)

  // The event put last, as sent, to say which rules matched it.
  const [sent, setSent] = useState<{ draft: DraftEvent; at: Date }>()

  function onOpenChange(next: boolean) {
    setOpen(next)
    // The event stays, to put again; only the last result goes.
    if (!next) {
      setOutcome(undefined)
      setSent(undefined)
      putEvent.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setOutcome(undefined)
    setSent(undefined)
    const draft = { source: source.trim(), detailType: detailType.trim(), detail }
    let result: Outcome
    try {
      result = await putEvent.mutateAsync(draft)
    } catch {
      return // shown under the form
    }
    setOutcome(result)
    setSent({ draft, at: new Date() })
    if (result.failedCount === 0) {
      toast.success("Put an event")
    }
  }

  const ready = source.trim() !== "" && detailType.trim() !== "" && !detailError

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <SendIcon data-icon="inline-start" />
        Put events
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Put an event</DialogTitle>
            <DialogDescription>
              On bus {bus}, in {instance} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="event-source">Source</FieldLabel>
            <Input
              id="event-source"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={source}
              onValueChange={(value) => setSource(value)}
            />
            <FieldDescription>Who sent the event; patterns often match on it.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="event-detail-type">Detail type</FieldLabel>
            <Input
              id="event-detail-type"
              autoComplete="off"
              required
              value={detailType}
              onValueChange={(value) => setDetailType(value)}
            />
          </Field>
          <Field data-invalid={detailError ? true : undefined}>
            <FieldLabel htmlFor="event-detail">Detail</FieldLabel>
            <Textarea
              id="event-detail"
              spellCheck={false}
              className="min-h-24 font-mono text-xs"
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              aria-invalid={detailError ? true : undefined}
            />
            <FieldDescription>A JSON object: the event's own data.</FieldDescription>
            {detailError && <FieldError>{detailError}</FieldError>}
          </Field>
          {putEvent.isError && <FieldError>{errorMessage(putEvent.error)}</FieldError>}
          {outcome && <OutcomeView outcome={outcome} />}
          {outcome?.entries[0]?.eventId && sent && (
            <WhereItWent
              instance={instance}
              bus={bus}
              event={sent.draft}
              eventId={outcome.entries[0].eventId}
              at={sent.at}
            />
          )}
          <DialogFooter>
            <Button type="submit" disabled={!ready || putEvent.isPending}>
              {putEvent.isPending ? "Putting…" : outcome ? "Put again" : "Put event"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** PutEvents reports a refused event in its output, so show each entry's result. */
function OutcomeView({ outcome }: { outcome: Outcome }) {
  return (
    <div role="status" className="grid gap-1 text-sm">
      <p>Failed entries: {outcome.failedCount}</p>
      <ul className="grid gap-1">
        {outcome.entries.map((entry, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: entries are in the order they were put, and never change
          <li key={i}>
            {entry.eventId ? (
              <>
                Event <span className="font-mono text-xs">{entry.eventId}</span>.
              </>
            ) : (
              <span className="text-destructive">
                {entry.errorCode}: {entry.errorMessage}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Each rule of the bus with whether its pattern matched the event put, asked of the instance. */
function WhereItWent({
  instance,
  bus,
  event,
  eventId,
  at,
}: {
  instance: string
  bus: string
  event: DraftEvent
  eventId: string
  at: Date
}) {
  const rules = useRules(instance, bus)
  const identity = useCallerIdentity(instance)
  const { current } = useInstanceChoice()
  if (!rules.data || !identity.data) return null
  const place = { account: identity.data.account, region: current?.region ?? "us-east-1" }
  const whole = JSON.stringify(envelope(event, place, eventId, at))
  const patterned = rules.data.filter((r) => r.eventPattern)
  return (
    <section role="status" aria-label="Where it went" className="flex flex-col gap-1 text-sm">
      {patterned.length === 0 && (
        <p className="text-muted-foreground">No rule on {bus} has a pattern: nothing got it.</p>
      )}
      <ul className="flex flex-col gap-1">
        {patterned.map((rule) => (
          <RuleMatch key={rule.name} instance={instance} bus={bus} rule={rule} event={whole} />
        ))}
      </ul>
    </section>
  )
}

function RuleMatch({
  instance,
  bus,
  rule,
  event,
}: {
  instance: string
  bus: string
  rule: Rule
  event: string
}) {
  const match = useQuery({
    queryKey: ["eventbridge", instance, "match", rule.name, event],
    queryFn: () => eventBridge.testEventPattern(instance, rule.eventPattern ?? "", event),
  })
  const targets = useRuleTargets(instance, bus, rule.name)
  let outcome: string
  if (match.isError) outcome = `can't tell: ${errorMessage(match.error)}`
  else if (match.data === undefined) outcome = "…"
  else if (!match.data) outcome = "didn't match"
  else if (!rule.enabled) outcome = "matched, but the rule is disabled"
  else {
    const names = (targets.data ?? []).map((t) => t.arn.slice(t.arn.lastIndexOf(":") + 1))
    outcome =
      names.length > 0 ? `matched: sent to ${names.join(", ")}` : "matched, but it has no targets"
  }
  return (
    <li>
      <span className="font-medium">{rule.name}</span> {outcome}
    </li>
  )
}
