import { PencilIcon } from "lucide-react"
import { useId, useState } from "react"
import type { Rule } from "@/api/eventbridge/client"
import { usePutRule, useTestEventPattern } from "@/api/eventbridge/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { envelope, eventTemplates } from "./events"
import { jsonObjectError } from "./json"

/** A template's event as a rule sees it in region, to test patterns against. */
function sampleEvent(region: string, template = eventTemplates[0].event): string {
  const event = envelope(
    template,
    { account: "000000000000", region },
    "11111111-2222-3333-4444-555555555555",
    new Date(),
  )
  return JSON.stringify(event, null, 2)
}

/** JSON text formatted, or as it is. */
function formatted(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/**
 * A rule's event pattern, formatted, editable in place (PutRule, keeping the
 * rule's state), with a test against a sample event (TestEventPattern).
 */
export function RulePattern({
  where,
  bus,
  rule,
}: {
  where: RegionParams
  bus: string
  rule: Rule
}) {
  const [editing, setEditing] = useState<string>()
  const [event, setEvent] = useState(() => sampleEvent(where.region))
  const put = usePutRule(where, bus)
  const test = useTestEventPattern(where)
  const eventId = useId()
  const patternId = useId()

  if (!rule.eventPattern) {
    return (
      <p className="text-sm">
        <span className="text-muted-foreground">Schedule: </span>
        <span className="font-mono text-xs">{rule.scheduleExpression}</span>
      </p>
    )
  }
  const pattern = editing ?? formatted(rule.eventPattern)
  const patternProblem = editing !== undefined ? jsonObjectError(editing) : undefined
  const eventProblem = jsonObjectError(event)

  async function save() {
    if (editing === undefined) return
    try {
      await put.mutateAsync({
        name: rule.name,
        description: rule.description,
        eventPattern: editing,
        enabled: rule.enabled,
      })
    } catch {
      return // shown below
    }
    toast.success(`Saved the pattern of ${rule.name}`)
    setEditing(undefined)
  }

  return (
    <div className="grid gap-4 py-1 md:grid-cols-2">
      <Field data-invalid={patternProblem ? true : undefined}>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor={patternId}>Event pattern</FieldLabel>
          {editing === undefined ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setEditing(formatted(rule.eventPattern ?? ""))}
            >
              <PencilIcon data-icon="inline-start" />
              Edit
            </Button>
          ) : (
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => setEditing(undefined)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={patternProblem !== undefined || put.isPending}
                onClick={() => void save()}
              >
                {put.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          )}
        </div>
        <Textarea
          id={patternId}
          spellCheck={false}
          readOnly={editing === undefined}
          className="min-h-32 font-mono text-xs"
          value={pattern}
          onChange={(e) => setEditing(e.target.value)}
          aria-invalid={patternProblem ? true : undefined}
        />
        {(patternProblem || put.isError) && (
          <FieldError>{patternProblem ?? errorMessage(put.error)}</FieldError>
        )}
      </Field>
      <Field data-invalid={eventProblem ? true : undefined}>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor={eventId}>Test event</FieldLabel>
          <Select
            value={null}
            placeholder="Start from a template"
            onValueChange={(next) => {
              const template = eventTemplates.find((t) => t.name === next)
              if (!template) return
              setEvent(sampleEvent(where.region, template.event))
              test.reset()
            }}
          >
            <SelectTrigger aria-label="Test event template" size="sm" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {eventTemplates.map((t) => (
                <SelectItem key={t.name} value={t.name} label={t.name}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            disabled={eventProblem !== undefined || patternProblem !== undefined || test.isPending}
            onClick={() => test.mutate({ pattern, event })}
          >
            Test pattern
          </Button>
        </div>
        <Textarea
          id={eventId}
          spellCheck={false}
          className="min-h-32 font-mono text-xs"
          value={event}
          onChange={(e) => {
            setEvent(e.target.value)
            test.reset()
          }}
          aria-invalid={eventProblem ? true : undefined}
        />
        <FieldDescription role="status">
          {eventProblem ??
            (test.isError
              ? errorMessage(test.error)
              : test.data === undefined
                ? "A whole event, envelope and detail, as EventBridge hands it to rules."
                : test.data
                  ? "Matches: the rule sends this event to its targets."
                  : "No match: the rule ignores this event.")}
        </FieldDescription>
      </Field>
    </div>
  )
}
