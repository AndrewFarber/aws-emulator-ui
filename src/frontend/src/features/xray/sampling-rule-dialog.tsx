import { PencilIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import type { Pair, XRaySamplingRule } from "@/api/xray/client"
import { useCreateSamplingRule, useUpdateSamplingRule, useXRayTags } from "@/api/xray/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
// Follow-up: share S3's pairs editor from components/ rather than importing it from S3.
import { PairsEditor } from "@/features/s3/pairs-editor"
import { errorMessage } from "@/lib/format"
import { tagChanges, tagsProblem } from "./groups"
import {
  isDefaultRule,
  newRule,
  newRuleForm,
  type RuleForm,
  ruleForm,
  ruleProblems,
  ruleUpdate,
} from "./sampling"

/** Creates a sampling rule; every matcher starts at "*", which matches anything. */
export function CreateSamplingRuleDialog({ instance }: { instance: string }) {
  const [open, setOpen] = useState(false)
  const create = useCreateSamplingRule(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) create.reset()
  }

  async function save(form: RuleForm, tags: Pair[]) {
    const tagged = tags.map((t) => ({ key: t.key.trim(), value: t.value }))
    await create.mutateAsync({ rule: newRule(form), tags: tagged })
    toast.success(`Created sampling rule ${form.name.trim()}`)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create rule
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Create sampling rule</DialogTitle>
          <DialogDescription>
            SDKs record the first requests each second up to the reservoir, then the rate of the
            rest. In {instance} only; nothing reaches real AWS.
          </DialogDescription>
        </DialogHeader>
        <RuleFormFields
          initial={newRuleForm()}
          initialTags={[]}
          isDefault={false}
          nameEditable
          submitLabel={create.isPending ? "Creating…" : "Create"}
          pending={create.isPending}
          error={create.isError ? errorMessage(create.error) : undefined}
          onSave={save}
        />
      </DialogContent>
    </Dialog>
  )
}

/** Edits a sampling rule; the Default rule's reservoir and rate only. */
export function EditSamplingRuleDialog({
  instance,
  rule,
}: {
  instance: string
  rule: XRaySamplingRule
}) {
  const [open, setOpen] = useState(false)
  const update = useUpdateSamplingRule(instance)
  const tags = useXRayTags(instance, rule.arn, open)
  const isDefault = isDefaultRule(rule)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) update.reset()
  }

  async function save(form: RuleForm, next: Pair[]) {
    const { set, remove } = tagChanges(tags.data ?? [], next)
    await update.mutateAsync({ arn: rule.arn, update: ruleUpdate(form, isDefault), set, remove })
    toast.success(`Saved sampling rule ${rule.name}`)
    setOpen(false)
  }

  let body: React.ReactNode
  if (tags.isPending) {
    body = <Skeleton className="h-60" />
  } else if (tags.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the rule's tags</AlertTitle>
        <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
      </Alert>
    )
  } else {
    body = (
      <RuleFormFields
        initial={ruleForm(rule)}
        initialTags={tags.data}
        isDefault={isDefault}
        nameEditable={false}
        submitLabel={update.isPending ? "Saving…" : "Save"}
        pending={update.isPending}
        error={update.isError ? errorMessage(update.error) : undefined}
        onSave={save}
      />
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`Edit sampling rule ${rule.name}`} />
        }
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit sampling rule {rule.name}</DialogTitle>
          <DialogDescription>
            {isDefault
              ? "Default applies when no other rule matches; only its reservoir and rate change."
              : "A rule can't be renamed. SDKs pick up a change the next time they fetch rules."}
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  )
}

/** The form's fields that match requests. */
type MatcherField = "serviceName" | "serviceType" | "host" | "method" | "urlPath" | "resourceArn"

/** The form with one matcher changed. */
function withMatcher(form: RuleForm, field: MatcherField, value: string): RuleForm {
  const next = { ...form }
  next[field] = value
  return next
}

/** The text fields that match requests, with their labels and IDs. */
const matchers: { field: MatcherField; label: string; id: string }[] = [
  { field: "serviceName", label: "Service name", id: "xray-rule-service" },
  { field: "serviceType", label: "Service type", id: "xray-rule-type" },
  { field: "host", label: "Host", id: "xray-rule-host" },
  { field: "method", label: "HTTP method", id: "xray-rule-method" },
  { field: "urlPath", label: "URL path", id: "xray-rule-path" },
  { field: "resourceArn", label: "Resource ARN", id: "xray-rule-arn" },
]

function RuleFormFields(props: {
  initial: RuleForm
  initialTags: Pair[]
  isDefault: boolean
  nameEditable: boolean
  submitLabel: string
  pending: boolean
  error?: string
  onSave: (form: RuleForm, tags: Pair[]) => Promise<void>
}) {
  const [form, setForm] = useState(props.initial)
  const [tags, setTags] = useState(props.initialTags)
  const set = (change: Partial<RuleForm>) => setForm({ ...form, ...change })
  const problems = ruleProblems(form, props.isDefault)
  const tagProblem = tagsProblem(tags)
  // Only the Default rule's reservoir and rate can change.
  const locked = props.isDefault

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await props.onSave(form, tags)
    } catch {
      // shown under the form
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <Field>
          <FieldLabel htmlFor="xray-rule-name">Rule name</FieldLabel>
          <Input
            id="xray-rule-name"
            autoFocus={props.nameEditable}
            autoComplete="off"
            spellCheck={false}
            required
            disabled={!props.nameEditable}
            placeholder="e.g. checkout-posts"
            value={form.name}
            onValueChange={(value) => set({ name: value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="xray-rule-priority">Priority</FieldLabel>
          <Input
            id="xray-rule-priority"
            type="number"
            min={1}
            max={9999}
            disabled={locked}
            value={form.priority}
            onValueChange={(value) => set({ priority: value })}
          />
        </Field>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        Rules apply by ascending priority, 1 to 9999; the first that matches wins.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor="xray-rule-reservoir">Reservoir</FieldLabel>
          <Input
            id="xray-rule-reservoir"
            type="number"
            min={0}
            value={form.reservoir}
            onValueChange={(value) => set({ reservoir: value })}
          />
          <FieldDescription>Requests a second recorded before the rate applies.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="xray-rule-rate">Rate (%)</FieldLabel>
          <Input
            id="xray-rule-rate"
            type="number"
            min={0}
            max={100}
            step="any"
            value={form.ratePercent}
            onValueChange={(value) => set({ ratePercent: value })}
          />
          <FieldDescription>Of the requests beyond the reservoir.</FieldDescription>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {matchers.map((m) => (
          <Field key={m.field}>
            <FieldLabel htmlFor={m.id}>{m.label}</FieldLabel>
            <Input
              id={m.id}
              autoComplete="off"
              spellCheck={false}
              disabled={locked}
              className="font-mono"
              value={form[m.field]}
              onValueChange={(value) => setForm(withMatcher(form, m.field, value))}
            />
          </Field>
        ))}
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        Each matcher takes * for any characters and ? for one.
      </p>
      {!locked && (
        <Field>
          <FieldLabel>Attributes</FieldLabel>
          <PairsEditor
            pairs={form.attributes}
            onChange={(attributes) => set({ attributes })}
            what="attribute"
          />
          <FieldDescription>Up to 5 segment attributes a request must have.</FieldDescription>
        </Field>
      )}
      <Field>
        <FieldLabel>Tags</FieldLabel>
        <PairsEditor pairs={tags} onChange={setTags} what="tag" />
        {tagProblem && <FieldError>{tagProblem}</FieldError>}
      </Field>
      {problems.length > 0 && <FieldError>{problems.join(" ")}</FieldError>}
      {props.error && <FieldError>{props.error}</FieldError>}
      <DialogFooter>
        <Button
          type="submit"
          disabled={problems.length > 0 || tagProblem !== undefined || props.pending}
        >
          {props.submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}
