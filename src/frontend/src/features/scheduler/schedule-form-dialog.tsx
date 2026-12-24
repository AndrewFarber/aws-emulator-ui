import { PencilIcon, PlusIcon } from "lucide-react"
import { useState } from "react"
import { trustsService } from "@/api/iam/policies"
import type { ScheduleForm } from "@/api/scheduler/client"
import { describe, knownTimeZone, nextRuns, parseExpression } from "@/api/scheduler/expressions"
import { type Schedule, wallLabel } from "@/api/scheduler/map"
import {
  useCandidates,
  useCreateRole,
  useGroups,
  useRoles,
  useSaveSchedule,
} from "@/api/scheduler/queries"
import { schedulerPrincipal, targetKind } from "@/api/scheduler/targets"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"

const kinds = [
  { value: "sqs", label: "SQS queue" },
  { value: "lambda", label: "Lambda function" },
  { value: "sns", label: "SNS topic" },
  { value: "stepfunctions", label: "Step Functions state machine" },
  { value: "eventbridge", label: "EventBridge event bus" },
] as const

/** Expressions to start from; "once" is filled in for a minute from now. */
const presets = [
  { label: "Every minute", expression: "rate(1 minute)" },
  { label: "Every hour", expression: "rate(1 hour)" },
  { label: "Weekdays 09:00", expression: "cron(0 9 ? * MON-FRI *)" },
  { label: "Once, in a minute", expression: "once" },
]

const blank: ScheduleForm = {
  name: "",
  group: "default",
  expression: "rate(1 minute)",
  timeZone: "UTC",
  targetArn: "",
  roleArn: "",
  input: "{}",
  enabled: true,
  deleteAfterCompletion: false,
  description: "",
}

function formOf(s: Schedule): ScheduleForm {
  return {
    name: s.name,
    group: s.group,
    expression: s.expression,
    timeZone: s.timeZone,
    targetArn: s.target.arn,
    roleArn: s.target.roleArn,
    input: s.target.input ?? "",
    enabled: s.state === "ENABLED",
    deleteAfterCompletion: s.afterCompletion === "DELETE",
    description: s.description ?? "",
  }
}

/**
 * Creates a schedule, or edits one (its name and group stay): an expression
 * read as it's typed (in words, with its next runs), a target from what this
 * instance has, its input, and a role Scheduler may assume.
 */
export function ScheduleFormDialog({
  where,
  editing,
}: {
  where: RegionParams
  editing?: Schedule
}) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<ScheduleForm>(editing ? formOf(editing) : blank)
  const [kind, setKind] = useState<string>(editing ? targetKind(editing.target.arn).kind : "sqs")
  const save = useSaveSchedule(where, editing !== undefined)
  const groups = useGroups(where)
  const candidates = useCandidates(where, open)
  const roles = useRoles(where, open)
  const createRole = useCreateRole(where)
  const set = (patch: Partial<ScheduleForm>) => setForm((f) => ({ ...f, ...patch }))

  const expression = parseExpression(form.expression)
  const zoneOk = knownTimeZone(form.timeZone)
  const runs =
    typeof expression === "string" || !zoneOk
      ? []
      : nextRuns(expression, Date.now(), { timeZone: form.timeZone }, 3)
  const trusting = (roles.data ?? []).filter((r) =>
    trustsService(r.trustPolicy, schedulerPrincipal),
  )
  const targets = (candidates.data ?? []).filter((c) => c.kind === kind)
  const ready =
    form.name.trim() !== "" &&
    typeof expression !== "string" &&
    zoneOk &&
    form.targetArn !== "" &&
    form.roleArn !== ""

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) setForm(editing ? formOf(editing) : blank)
    else save.reset()
  }

  function preset(p: (typeof presets)[number]) {
    if (p.expression !== "once") {
      set({ expression: p.expression, deleteAfterCompletion: false })
      return
    }
    const inAMinute = wallLabel(Date.now() + 60_000, form.timeZone).replace(" ", "T")
    set({ expression: `at(${inAMinute})`, deleteAfterCompletion: true })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await save.mutateAsync({ ...form, name: form.name.trim() })
    } catch {
      return // shown under the form
    }
    toast.success(editing ? `Saved schedule ${form.name}` : `Created schedule ${form.name.trim()}`)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant={editing ? "outline" : "default"} />}>
        {editing ? <PencilIcon data-icon="inline-start" /> : <PlusIcon data-icon="inline-start" />}
        {editing ? "Edit" : "Create schedule"}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.name}` : "Create schedule"}</DialogTitle>
            <DialogDescription>
              In {whereText(where)} only; it fires into this instance&apos;s services.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="schedule-name">Name</FieldLabel>
              <Input
                id="schedule-name"
                autoComplete="off"
                spellCheck={false}
                disabled={editing !== undefined}
                value={form.name}
                onValueChange={(v) => set({ name: v })}
              />
            </Field>
            <Field>
              <FieldLabel>Group</FieldLabel>
              <Select
                value={form.group}
                disabled={editing !== undefined}
                onValueChange={(v) => set({ group: (v as string) ?? "default" })}
              >
                <SelectTrigger aria-label="Group" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(groups.data ?? [{ name: "default" }]).map((g) => (
                    <SelectItem key={g.name} value={g.name} label={g.name}>
                      {g.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field data-invalid={typeof expression === "string" ? true : undefined}>
            <FieldLabel htmlFor="schedule-expression">Expression</FieldLabel>
            <div className="flex flex-wrap gap-1">
              {presets.map((p) => (
                <Button
                  key={p.label}
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => preset(p)}
                >
                  {p.label}
                </Button>
              ))}
            </div>
            <Input
              id="schedule-expression"
              autoComplete="off"
              spellCheck={false}
              className="font-mono text-xs"
              value={form.expression}
              onValueChange={(v) => set({ expression: v })}
            />
            {typeof expression === "string" ? (
              <FieldError>{expression}</FieldError>
            ) : (
              <FieldDescription>
                {describe(expression)}
                {runs.length > 0 &&
                  `; next ${runs.map((t) => wallLabel(t, form.timeZone)).join(", ")}`}
                {runs.length === 0 && zoneOk && "; it won't run again"}
              </FieldDescription>
            )}
          </Field>
          <Field data-invalid={zoneOk ? undefined : true}>
            <FieldLabel htmlFor="schedule-zone">Time zone</FieldLabel>
            <Input
              id="schedule-zone"
              list="schedule-zones"
              autoComplete="off"
              spellCheck={false}
              value={form.timeZone}
              onValueChange={(v) => set({ timeZone: v })}
            />
            <datalist id="schedule-zones">
              {Intl.supportedValuesOf("timeZone").map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
            {!zoneOk && <FieldError>Not an IANA time zone, such as Europe/Berlin.</FieldError>}
          </Field>
          <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
            <Field>
              <FieldLabel>Target</FieldLabel>
              <Select
                value={kind}
                onValueChange={(v) => {
                  setKind((v as string) ?? "sqs")
                  set({ targetArn: "" })
                }}
              >
                <SelectTrigger aria-label="Target type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {kinds.map((k) => (
                    <SelectItem key={k.value} value={k.value} label={k.label}>
                      {k.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Which</FieldLabel>
              <Select
                value={form.targetArn || null}
                onValueChange={(v) => set({ targetArn: (v as string) ?? "" })}
              >
                <SelectTrigger aria-label="Target" className="w-full">
                  <SelectValue
                    placeholder={
                      candidates.isPending
                        ? "Reading…"
                        : targets.length
                          ? "Choose one"
                          : "None here"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((t) => (
                    <SelectItem key={t.arn} value={t.arn} label={t.name}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="schedule-input">Input</FieldLabel>
            <Textarea
              id="schedule-input"
              spellCheck={false}
              className="min-h-20 font-mono text-xs"
              value={form.input}
              onChange={(e) => set({ input: e.target.value })}
            />
            <FieldDescription>
              What the target receives: the message, the event, the payload.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Role</FieldLabel>
            <div className="flex flex-wrap gap-2">
              <Select
                value={form.roleArn || null}
                onValueChange={(v) => set({ roleArn: (v as string) ?? "" })}
              >
                <SelectTrigger aria-label="Role" className="w-80">
                  <SelectValue placeholder={roles.isPending ? "Reading roles…" : "Choose a role"} />
                </SelectTrigger>
                <SelectContent>
                  {trusting.map((r) => (
                    <SelectItem key={r.arn} value={r.arn} label={r.name}>
                      {r.name}
                    </SelectItem>
                  ))}
                  {form.roleArn && !trusting.some((r) => r.arn === form.roleArn) && (
                    <SelectItem
                      value={form.roleArn}
                      label={form.roleArn.split("/").at(-1) ?? form.roleArn}
                    >
                      {form.roleArn.split("/").at(-1)}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                disabled={createRole.isPending}
                onClick={async () => {
                  try {
                    set({ roleArn: await createRole.mutateAsync() })
                  } catch {
                    // shown under the field
                  }
                }}
              >
                {createRole.isPending ? "Creating…" : "Create a role for Scheduler"}
              </Button>
            </div>
            <FieldDescription>
              Roles that let scheduler.amazonaws.com assume them; this release refuses others. A
              role that may not call the target makes the schedule deliver nothing, without an
              error.
            </FieldDescription>
            {createRole.isError && <FieldError>{errorMessage(createRole.error)}</FieldError>}
          </Field>
          <div className="flex flex-wrap gap-6 text-sm">
            <span className="flex items-center gap-2">
              <Switch
                aria-label="Enabled"
                checked={form.enabled}
                onCheckedChange={(enabled) => set({ enabled })}
              />
              Enabled
            </span>
            <span className="flex items-center gap-2">
              <Switch
                aria-label="Delete after its last run"
                checked={form.deleteAfterCompletion}
                onCheckedChange={(deleteAfterCompletion) => set({ deleteAfterCompletion })}
              />
              Delete after its last run
            </span>
          </div>
          {save.isError && <FieldError>{errorMessage(save.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || save.isPending}>
              {save.isPending ? "Saving…" : editing ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
