import { useId } from "react"
import { fifoSuffix } from "@/api/sqs/map"
import { useQueues } from "@/api/sqs/queries"
import {
  maxReceiveLimits,
  type NumberSetting,
  numberSettings,
  type SettingsForm,
  type SettingsProblems,
} from "@/api/sqs/settings"
import type { RegionParams } from "@/api/types"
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
import { sizeLabel } from "@/lib/format"
import { durationLabel } from "./labels"

/** The Select's value for no dead-letter queue: a Select item can't have an empty value. */
const noDeadLetter = "-"

/**
 * A queue's settings as Create queue and Edit settings show them, grouped as
 * AWS's console groups them: configuration, FIFO, dead-letter queue and, with
 * policies, the access and redrive allow policies as JSON.
 */
export function SettingsFields({
  where,
  queue,
  fifo,
  form,
  onChange,
  problems,
  placeholders,
  policies,
}: {
  where: RegionParams
  /** The queue being edited, which can't be its own dead-letter queue; none when creating. */
  queue?: string
  fifo: boolean
  form: SettingsForm
  onChange: (form: SettingsForm) => void
  problems: SettingsProblems
  /** Show SQS's defaults in the empty numbers: on Create queue, where empty keeps them. */
  placeholders: boolean
  /** Show the access and redrive allow policies (Edit settings). */
  policies: boolean
}) {
  const id = useId()
  const queues = useQueues(where)
  const set = (change: Partial<SettingsForm>) => onChange({ ...form, ...change })
  const setNumber = (key: NumberSetting, value: string) => {
    const next = { ...form }
    next[key] = value
    onChange(next)
  }
  // A dead-letter queue is of the same type as its source: FIFO for FIFO.
  const candidates = (queues.data ?? []).filter(
    (q) => q.name !== queue && q.name.endsWith(fifoSuffix) === fifo,
  )
  const awsDefault = (setting: (typeof numberSettings)[number]) =>
    setting.unit === "bytes" ? sizeLabel(setting.awsDefault) : durationLabel(setting.awsDefault)

  return (
    <div className="grid gap-4">
      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-medium">Configuration</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {numberSettings.map((setting) => (
            <Field key={setting.key} data-invalid={problems[setting.key] ? true : undefined}>
              <FieldLabel htmlFor={`${id}-${setting.key}`}>
                {setting.label} ({setting.unit})
              </FieldLabel>
              <Input
                id={`${id}-${setting.key}`}
                type="number"
                min={setting.min}
                max={setting.max}
                placeholder={placeholders ? String(setting.awsDefault) : undefined}
                value={form[setting.key]}
                onValueChange={(value) => setNumber(setting.key, value)}
                aria-invalid={problems[setting.key] ? true : undefined}
              />
              {problems[setting.key] ? (
                <FieldError>{problems[setting.key]}</FieldError>
              ) : (
                <FieldDescription>SQS's default: {awsDefault(setting)}.</FieldDescription>
              )}
            </Field>
          ))}
        </div>
      </fieldset>
      {fifo && (
        <div className="flex items-center gap-3 text-sm">
          <Switch
            aria-label="Content-based deduplication"
            checked={form.contentBasedDeduplication}
            onCheckedChange={(on) => set({ contentBasedDeduplication: on })}
          />
          <span>
            Content-based deduplication: a repeated body within 5 minutes is dropped, so sends need
            no deduplication ID
          </span>
        </div>
      )}
      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-medium">Dead-letter queue</legend>
        <div className="flex flex-wrap items-start gap-3">
          <Field className="w-64">
            <FieldLabel>Queue</FieldLabel>
            <Select
              value={form.deadLetterQueue === "" ? noDeadLetter : form.deadLetterQueue}
              onValueChange={(next) => {
                const name = (next as string | null) ?? noDeadLetter
                set({ deadLetterQueue: name === noDeadLetter ? "" : name })
              }}
            >
              <SelectTrigger aria-label="Dead-letter queue" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={noDeadLetter} label="None">
                  None
                </SelectItem>
                {candidates.map((q) => (
                  <SelectItem key={q.url} value={q.name} label={q.name}>
                    {q.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {form.deadLetterQueue !== "" && (
            <Field className="w-40" data-invalid={problems.maxReceiveCount ? true : undefined}>
              <FieldLabel htmlFor={`${id}-receives`}>Maximum receives</FieldLabel>
              <Input
                id={`${id}-receives`}
                type="number"
                min={maxReceiveLimits.min}
                max={maxReceiveLimits.max}
                value={form.maxReceiveCount}
                onValueChange={(value) => set({ maxReceiveCount: value })}
                aria-invalid={problems.maxReceiveCount ? true : undefined}
              />
              {problems.maxReceiveCount && <FieldError>{problems.maxReceiveCount}</FieldError>}
            </Field>
          )}
        </div>
        <FieldDescription>
          A message received more times than this moves to the dead-letter queue, which must be{" "}
          {fifo ? "a FIFO queue" : "a standard queue"}.
        </FieldDescription>
      </fieldset>
      {policies && (
        <>
          <Field data-invalid={problems.policy ? true : undefined}>
            <FieldLabel htmlFor={`${id}-policy`}>Access policy (JSON)</FieldLabel>
            <Textarea
              id={`${id}-policy`}
              className="min-h-32 font-mono text-xs"
              spellCheck={false}
              value={form.policy}
              onChange={(e) => set({ policy: e.target.value })}
              aria-invalid={problems.policy ? true : undefined}
            />
            {problems.policy ? (
              <FieldError>{problems.policy}</FieldError>
            ) : (
              <FieldDescription>
                Who may send and receive, such as an SNS topic or an EventBridge rule. Empty removes
                it.
              </FieldDescription>
            )}
          </Field>
          <Field data-invalid={problems.redriveAllowPolicy ? true : undefined}>
            <FieldLabel htmlFor={`${id}-redrive-allow`}>Redrive allow policy (JSON)</FieldLabel>
            <Textarea
              id={`${id}-redrive-allow`}
              className="min-h-20 font-mono text-xs"
              spellCheck={false}
              value={form.redriveAllowPolicy}
              onChange={(e) => set({ redriveAllowPolicy: e.target.value })}
              aria-invalid={problems.redriveAllowPolicy ? true : undefined}
            />
            {problems.redriveAllowPolicy ? (
              <FieldError>{problems.redriveAllowPolicy}</FieldError>
            ) : (
              <FieldDescription>
                Which queues may use this one as their dead-letter queue. Empty allows any.
              </FieldDescription>
            )}
          </Field>
        </>
      )}
    </div>
  )
}
