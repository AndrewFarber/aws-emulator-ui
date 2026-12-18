import { SendIcon } from "lucide-react"
import { useState } from "react"

import type { PutEventsEntry } from "@/api/eventbridge/client"
import { usePutEvent } from "@/api/eventbridge/queries"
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

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setSource(defaultSource)
      setDetailType(defaultDetailType)
      setDetail(defaultDetail)
      setOutcome(undefined)
      putEvent.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setOutcome(undefined)
    let result: Outcome
    try {
      result = await putEvent.mutateAsync({
        source: source.trim(),
        detailType: detailType.trim(),
        detail,
      })
    } catch {
      return // shown under the form
    }
    setOutcome(result)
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
          <DialogFooter>
            <Button type="submit" disabled={!ready || putEvent.isPending}>
              {putEvent.isPending ? "Putting…" : "Put event"}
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
                Event <span className="font-mono text-xs">{entry.eventId}</span>. Matching rules
                have sent it to their targets.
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
