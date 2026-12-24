import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { defaultEventBus } from "@/api/eventbridge/client"
import { usePutRule } from "@/api/eventbridge/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"
import { jsonObjectError } from "./json"

/** What a new rule matches on, before anyone edits it. */
const defaultPattern = '{"source": ["my.app"]}'
const defaultSchedule = "rate(5 minutes)"

/** How a rule fires: when an event matches its pattern, or on a schedule. */
type Trigger = "pattern" | "schedule"

/**
 * Creates an enabled rule on a bus. A rule matches events by a pattern; on
 * the default bus it can fire on a schedule instead.
 */
export function CreateRuleDialog({ where, bus }: { where: RegionParams; bus: string }) {
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [trigger, setTrigger] = useState<Trigger>("pattern")
  const [pattern, setPattern] = useState(defaultPattern)
  const [schedule, setSchedule] = useState(defaultSchedule)
  const putRule = usePutRule(where, bus)

  // Only the default bus takes a schedule.
  const canSchedule = bus === defaultEventBus
  const isPattern = trigger === "pattern"
  const patternError = isPattern ? jsonObjectError(pattern) : undefined

  const dialog = useFormDialog({
    mutation: putRule,
    onClose: () => {
      setName("")
      setDescription("")
      setTrigger("pattern")
      setPattern(defaultPattern)
      setSchedule(defaultSchedule)
    },
  })

  async function save() {
    const rule = name.trim()
    await putRule.mutateAsync({
      name: rule,
      description: description.trim(),
      eventPattern: isPattern ? pattern : undefined,
      scheduleExpression: isPattern ? undefined : schedule.trim(),
    })
    toast.success(`Created rule "${rule}"`)
  }

  const ready = name.trim() !== "" && (isPattern ? !patternError : schedule.trim() !== "")

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create rule
        </>
      }
      title="Create rule"
      description={
        <>
          On bus {bus}, in {whereText(where)} only; nothing reaches real AWS.
        </>
      }
      mutation={putRule}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!ready}
    >
      <Field>
        <FieldLabel htmlFor="rule-name">Name</FieldLabel>
        <Input
          id="rule-name"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          required
          value={name}
          onValueChange={(value) => setName(value)}
        />
        <FieldDescription>
          Up to 64 characters: letters, numbers, dots, hyphens and underscores.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="rule-description">Description (optional)</FieldLabel>
        <Input
          id="rule-description"
          autoComplete="off"
          value={description}
          onValueChange={(value) => setDescription(value)}
        />
      </Field>
      {canSchedule && (
        <Field>
          <FieldLabel>Fires</FieldLabel>
          <Select
            value={trigger}
            onValueChange={(next) => setTrigger(next === "schedule" ? "schedule" : "pattern")}
          >
            <SelectTrigger aria-label="Fires" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pattern" label="When an event matches">
                When an event matches
              </SelectItem>
              <SelectItem value="schedule" label="On a schedule">
                On a schedule
              </SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}
      {isPattern ? (
        <Field data-invalid={patternError ? true : undefined}>
          <FieldLabel htmlFor="rule-pattern">Event pattern</FieldLabel>
          <Textarea
            id="rule-pattern"
            spellCheck={false}
            className="min-h-24 font-mono text-xs"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            aria-invalid={patternError ? true : undefined}
          />
          <FieldDescription>
            JSON. Each field lists the values it matches, e.g. events whose source is my.app.
          </FieldDescription>
          {patternError && <FieldError>{patternError}</FieldError>}
        </Field>
      ) : (
        <Field>
          <FieldLabel htmlFor="rule-schedule">Schedule expression</FieldLabel>
          <Input
            id="rule-schedule"
            autoComplete="off"
            spellCheck={false}
            required
            value={schedule}
            onValueChange={(value) => setSchedule(value)}
          />
          <FieldDescription>
            rate(5 minutes), or cron(0 12 * * ? *) for noon UTC every day.
          </FieldDescription>
        </Field>
      )}
    </FormDialog>
  )
}
