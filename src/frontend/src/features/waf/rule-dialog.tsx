import { PencilIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import type { WafRule, WafWebAcl } from "@/api/waf/client"
import { usePutWafRule, useWafIpSets, useWafManagedRuleGroups } from "@/api/waf/queries"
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
import { wafErrorMessage } from "./errors"
import { ruleActions } from "./rule-order"
import {
  buildRule,
  newRuleForm,
  type PositionalConstraint,
  positionalConstraints,
  type RuleAction,
  type RuleForm,
  type RuleKind,
  rateLimitRange,
  ruleFormFor,
  ruleFormProblem,
  ruleJsonText,
  type StringField,
  stringFields,
} from "./rules"

/** The rule kinds, with their names; the managed one only shows when WAF offers groups. */
const ruleKinds: { value: RuleKind; label: string }[] = [
  { value: "ipSet", label: "IP set match" },
  { value: "rate", label: "Rate-based" },
  { value: "geo", label: "Geo match" },
  { value: "string", label: "String match" },
  { value: "managed", label: "Managed rule group" },
  { value: "json", label: "JSON (any rule)" },
]

/** The rule the JSON editor starts with when the form's fields can't make one yet. */
const starterRule = {
  Name: "my-rule",
  Priority: 0,
  Action: { Block: {} },
  Statement: {
    SqliMatchStatement: {
      FieldToMatch: { QueryString: {} },
      TextTransformations: [{ Priority: 0, Type: "URL_DECODE" }],
    },
  },
}

/**
 * Adds a rule to a web ACL, or with rule set, edits that one. Rules the form
 * offers get its fields; any other rule opens in the JSON editor. Each save
 * reads the web ACL afresh, for its lock token, and writes all its rules back.
 */
export function RuleDialog({
  instance,
  acl,
  rule,
}: {
  instance: string
  acl: WafWebAcl
  rule?: WafRule
}) {
  const editing = rule !== undefined
  const initialForm = () => (rule ? ruleFormFor(rule, acl.rules) : newRuleForm(acl.rules))
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<RuleForm>(initialForm)
  const put = usePutWafRule(instance, acl)
  const managedGroups = useWafManagedRuleGroups(instance, acl.scope)
  const offersManaged = (managedGroups.data?.length ?? 0) > 0
  const kinds = ruleKinds.filter(
    (k) => k.value !== "managed" || offersManaged || form.kind === "managed",
  )

  // Each opening starts from the rule as it is now, which an earlier save may have changed.
  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setForm(initialForm())
      put.reset()
    }
  }

  /** Changes some of the form's fields. */
  function change(fields: Partial<RuleForm>) {
    setForm((current) => ({ ...current, ...fields }))
  }

  /** Switches the rule kind; the JSON editor starts from what the fields describe. */
  function changeKind(kind: RuleKind) {
    if (kind !== "json") {
      change({ kind })
      return
    }
    const fromFields = ruleFormProblem(form, acl.rules, rule?.name) === undefined
    const json = fromFields ? buildRule(form, rule?.raw) : starterRule
    change({ kind, json: ruleJsonText(json) })
  }

  const problem = ruleFormProblem(form, acl.rules, rule?.name)
  const typedSomething = form.name !== "" || form.kind === "json"

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const built = buildRule(form, rule?.raw)
    try {
      await put.mutateAsync({ rule: built, replacing: rule?.name })
    } catch {
      return // shown under the form
    }
    toast.success(editing ? `Saved rule ${built.Name}` : `Added rule ${built.Name}`)
    setOpen(false)
  }

  const trigger = editing ? (
    <DialogTrigger
      render={<Button variant="ghost" size="icon-sm" aria-label={`Edit rule ${rule.name}`} />}
    >
      <PencilIcon />
    </DialogTrigger>
  ) : (
    <DialogTrigger render={<Button />}>
      <PlusIcon data-icon="inline-start" />
      Add rule
    </DialogTrigger>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger}
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit rule ${rule.name}` : "Add rule"}</DialogTitle>
            <DialogDescription>
              Rules run from the lowest priority up; the first Allow or Block decides the request.
              In {instance} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Rule type</FieldLabel>
            <Select
              value={form.kind}
              onValueChange={(next) => changeKind((next as RuleKind | null) ?? form.kind)}
            >
              <SelectTrigger aria-label="Rule type" className="w-full">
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
          {form.kind === "json" ? (
            <JsonFields form={form} onChange={change} />
          ) : (
            <>
              <CommonFields form={form} onChange={change} />
              <KindFields instance={instance} acl={acl} form={form} onChange={change} />
            </>
          )}
          {typedSomething && problem && <FieldError>{problem}</FieldError>}
          {put.isError && <FieldError>{wafErrorMessage(put.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || put.isPending}>
              {put.isPending ? "Saving…" : "Save rule"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

type FieldsProps = { form: RuleForm; onChange: (fields: Partial<RuleForm>) => void }

/** Name, priority and action, which every kind but JSON has. */
function CommonFields({ form, onChange }: FieldsProps) {
  return (
    <>
      <div className="grid grid-cols-[1fr_auto] gap-4">
        <Field>
          <FieldLabel htmlFor="waf-rule-name">Rule name</FieldLabel>
          <Input
            id="waf-rule-name"
            autoComplete="off"
            spellCheck={false}
            required
            placeholder="block-bad-ips"
            value={form.name}
            onValueChange={(name) => onChange({ name })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="waf-rule-priority">Priority</FieldLabel>
          <Input
            id="waf-rule-priority"
            type="number"
            min={0}
            required
            className="w-24"
            value={form.priority}
            onValueChange={(priority) => onChange({ priority })}
          />
        </Field>
      </div>
      {form.kind === "managed" ? (
        <div className="flex items-center gap-3 text-sm">
          <Switch
            aria-label="Only count matches"
            checked={form.countOnly}
            onCheckedChange={(countOnly) => onChange({ countOnly })}
          />
          <span>Only count matches, instead of the group's own actions</span>
        </div>
      ) : (
        <Field>
          <FieldLabel>Action</FieldLabel>
          <Select
            value={form.action}
            onValueChange={(next) => onChange({ action: (next as RuleAction | null) ?? "Block" })}
          >
            <SelectTrigger aria-label="Action" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ruleActions.map((a) => (
                <SelectItem key={a} value={a} label={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>Count records a match and lets the next rule run.</FieldDescription>
        </Field>
      )}
    </>
  )
}

/** The fields of the chosen kind. */
function KindFields({
  instance,
  acl,
  form,
  onChange,
}: FieldsProps & { instance: string; acl: WafWebAcl }) {
  switch (form.kind) {
    case "ipSet":
      return <IpSetField instance={instance} acl={acl} form={form} onChange={onChange} />
    case "rate":
      return (
        <Field>
          <FieldLabel htmlFor="waf-rule-limit">Limit</FieldLabel>
          <Input
            id="waf-rule-limit"
            type="number"
            min={rateLimitRange.min}
            className="w-40"
            value={form.rateLimit}
            onValueChange={(rateLimit) => onChange({ rateLimit })}
          />
          <FieldDescription>
            Requests one IP address may make in 5 minutes; the rule matches the ones after that.
          </FieldDescription>
        </Field>
      )
    case "geo":
      return (
        <Field>
          <FieldLabel htmlFor="waf-rule-countries">Country codes</FieldLabel>
          <Input
            id="waf-rule-countries"
            autoComplete="off"
            spellCheck={false}
            placeholder="US, CA"
            value={form.countryCodes}
            onValueChange={(countryCodes) => onChange({ countryCodes })}
          />
          <FieldDescription>
            Two-letter ISO codes, separated by commas. The emulator may not know a local client's
            country.
          </FieldDescription>
        </Field>
      )
    case "string":
      return <StringMatchFields form={form} onChange={onChange} />
    case "managed":
      return <ManagedGroupField instance={instance} acl={acl} form={form} onChange={onChange} />
    case "json":
      return null
  }
}

function IpSetField({
  instance,
  acl,
  form,
  onChange,
}: FieldsProps & { instance: string; acl: WafWebAcl }) {
  const ipSets = useWafIpSets(instance, acl.scope)
  const options = ipSets.data ?? []
  let description = "IP sets in the same scope as this web ACL."
  if (ipSets.isError) description = `Couldn't list IP sets: ${wafErrorMessage(ipSets.error)}`
  if (ipSets.isSuccess && options.length === 0) {
    description = "There are no IP sets in this scope yet: create one on the IP sets page."
  }
  return (
    <Field>
      <FieldLabel>IP set</FieldLabel>
      <Select
        items={options.map((s) => ({ value: s.arn, label: s.name }))}
        value={form.ipSetArn || null}
        onValueChange={(next) => onChange({ ipSetArn: (next as string | null) ?? "" })}
      >
        <SelectTrigger aria-label="IP set" className="w-full">
          <SelectValue placeholder={ipSets.isPending ? "Loading…" : "Pick an IP set"} />
        </SelectTrigger>
        <SelectContent>
          {options.map((s) => (
            <SelectItem key={s.arn} value={s.arn} label={s.name}>
              {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>{description}</FieldDescription>
    </Field>
  )
}

function StringMatchFields({ form, onChange }: FieldsProps) {
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <Field>
          <FieldLabel>Look in</FieldLabel>
          <Select
            value={form.field}
            onValueChange={(next) => onChange({ field: (next as StringField | null) ?? "UriPath" })}
          >
            <SelectTrigger aria-label="Look in" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {stringFields.map((f) => (
                <SelectItem key={f.value} value={f.value} label={f.label}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel>Match</FieldLabel>
          <Select
            value={form.positional}
            onValueChange={(next) =>
              onChange({ positional: (next as PositionalConstraint | null) ?? "CONTAINS" })
            }
          >
            <SelectTrigger aria-label="Match" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {positionalConstraints.map((p) => (
                <SelectItem key={p.value} value={p.value} label={p.label}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {form.field === "SingleHeader" && (
        <Field>
          <FieldLabel htmlFor="waf-rule-header">Header name</FieldLabel>
          <Input
            id="waf-rule-header"
            autoComplete="off"
            spellCheck={false}
            placeholder="user-agent"
            value={form.headerName}
            onValueChange={(headerName) => onChange({ headerName })}
          />
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="waf-rule-search">Search string</FieldLabel>
        <Input
          id="waf-rule-search"
          autoComplete="off"
          spellCheck={false}
          placeholder="/admin"
          value={form.searchString}
          onValueChange={(searchString) => onChange({ searchString })}
        />
      </Field>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Lowercase the request first"
          checked={form.lowercase}
          onCheckedChange={(lowercase) => onChange({ lowercase })}
        />
        <span>
          Lowercase the request first (text transformation LOWERCASE), so write the search string in
          lowercase
        </span>
      </div>
    </>
  )
}

function ManagedGroupField({
  instance,
  acl,
  form,
  onChange,
}: FieldsProps & { instance: string; acl: WafWebAcl }) {
  const groups = useWafManagedRuleGroups(instance, acl.scope)
  const options = groups.data ?? []
  const chosen = options.find((g) => `${g.vendor}/${g.name}` === form.managedGroup)
  return (
    <Field>
      <FieldLabel>Managed rule group</FieldLabel>
      <Select
        items={options.map((g) => ({ value: `${g.vendor}/${g.name}`, label: g.name }))}
        value={form.managedGroup || null}
        onValueChange={(next) => onChange({ managedGroup: (next as string | null) ?? "" })}
      >
        <SelectTrigger aria-label="Managed rule group" className="w-full">
          <SelectValue placeholder="Pick a rule group" />
        </SelectTrigger>
        <SelectContent>
          {options.map((g) => {
            const value = `${g.vendor}/${g.name}`
            return (
              <SelectItem key={value} value={value} label={g.name}>
                {g.name}
              </SelectItem>
            )
          })}
        </SelectContent>
      </Select>
      {chosen && <FieldDescription>{chosen.description}</FieldDescription>}
    </Field>
  )
}

function JsonFields({ form, onChange }: FieldsProps) {
  return (
    <Field>
      <FieldLabel htmlFor="waf-rule-json">Rule JSON</FieldLabel>
      <Textarea
        id="waf-rule-json"
        spellCheck={false}
        className="max-h-96 min-h-56 font-mono text-xs"
        value={form.json}
        onChange={(e) => onChange({ json: e.target.value })}
      />
      <FieldDescription>
        One WAF Rule: Name, Priority, Statement, and Action (or OverrideAction for a rule group).
        Without a VisibilityConfig, metrics and samples are turned on under the rule's name. Blob
        members, such as a SearchString, are base64.
      </FieldDescription>
    </Field>
  )
}
