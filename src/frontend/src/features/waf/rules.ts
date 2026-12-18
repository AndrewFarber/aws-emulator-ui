// Web ACL rules: a summary of each for the table, and the rule form's kinds,
// built into WAF's Rule and read back from one.

import { type WafRule, wafVisibility } from "@/api/waf/client"
import { errorMessage } from "@/lib/format"

/** The rule kinds the form offers; json takes any rule WAF accepts. */
export type RuleKind = "ipSet" | "rate" | "geo" | "string" | "managed" | "json"

/** The actions a rule of the form can take on a request it matches. */
export const ruleActions = ["Allow", "Block", "Count"] as const

export type RuleAction = (typeof ruleActions)[number]

/** The parts of a request a string match can look in, with their names. */
export const stringFields = [
  { value: "UriPath", label: "URI path" },
  { value: "QueryString", label: "Query string" },
  { value: "SingleHeader", label: "Header" },
] as const

export type StringField = (typeof stringFields)[number]["value"]

/** Where in the part a string match looks for its string, with their names. */
export const positionalConstraints = [
  { value: "CONTAINS", label: "Contains" },
  { value: "CONTAINS_WORD", label: "Contains the word" },
  { value: "STARTS_WITH", label: "Starts with" },
  { value: "ENDS_WITH", label: "Ends with" },
  { value: "EXACTLY", label: "Is exactly" },
] as const

export type PositionalConstraint = (typeof positionalConstraints)[number]["value"]

/** Everything the rule form holds; each kind reads its own fields. */
export type RuleForm = {
  kind: RuleKind
  name: string
  priority: string
  action: RuleAction
  /** A managed rule group only: count what its rules match instead of acting on it. */
  countOnly: boolean
  ipSetArn: string
  rateLimit: string
  countryCodes: string
  field: StringField
  headerName: string
  positional: PositionalConstraint
  searchString: string
  lowercase: boolean
  /** The managed rule group, as vendor and name: "AWS/AWSManagedRulesCommonRuleSet". */
  managedGroup: string
  json: string
}

/** The fewest requests in five minutes a rate-based rule can allow, and the most. */
export const rateLimitRange = { min: 10, max: 2_000_000_000 }

/** WAF's pattern for the names of rules, web ACLs and IP sets. */
export const wafNamePattern = /^[\w-]{1,128}$/

/** A rule as WAF's JSON: one object with these members. */
type RuleJson = Record<string, unknown>

/** A value as an object, or an empty one when it isn't one. */
function asObject(value: unknown): Record<string, unknown> {
  const isObject = typeof value === "object" && value !== null && !Array.isArray(value)
  return isObject ? (value as Record<string, unknown>) : {}
}

/** Text as base64 of its UTF-8 bytes, as WAF's blob members travel. */
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** base64 back to text; text that isn't base64 is shown as it is. */
function fromBase64(encoded: string): string {
  try {
    const binary = atob(encoded)
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return encoded
  }
}

/** The last part of an ARN's path: an IP set's ARN ends in its name and ID. */
export function ipSetNameFromArn(arn: string): string {
  const parts = arn.split("/")
  return parts.length >= 3 ? parts[parts.length - 2] : arn
}

/** What a rule does with a request it matches, in words. */
export function actionLabel(rule: RuleJson): string {
  const action = asObject(rule.Action)
  const actionName = Object.keys(action)[0]
  if (actionName) return actionName
  const override = asObject(rule.OverrideAction)
  if ("Count" in override) return "Count (override)"
  if ("None" in override) return "Rule group's own"
  return "—"
}

/** The part of a request a statement's FieldToMatch names, in words. */
function fieldLabel(fieldToMatch: unknown): string {
  const field = asObject(fieldToMatch)
  const header = asObject(field.SingleHeader)
  if (typeof header.Name === "string") return `Header ${header.Name}`
  const known = stringFields.find((f) => f.value in field)
  if (known) return known.label
  return Object.keys(field)[0] ?? "Request"
}

/** A statement in words, short enough for a table cell. */
export function describeStatement(statementJson: unknown): string {
  const statement = asObject(statementJson)
  const ipSet = asObject(statement.IPSetReferenceStatement)
  if (typeof ipSet.ARN === "string") {
    return `Client IP in IP set ${ipSetNameFromArn(ipSet.ARN)}`
  }
  const rate = asObject(statement.RateBasedStatement)
  if (rate.Limit !== undefined) {
    const window = rate.EvaluationWindowSec ?? 300
    const per = rate.AggregateKeyType === "IP" ? "one IP" : `one ${rate.AggregateKeyType} key`
    return `More than ${rate.Limit} requests in ${window} s from ${per}`
  }
  const geo = asObject(statement.GeoMatchStatement)
  if (Array.isArray(geo.CountryCodes)) {
    return `Country is ${geo.CountryCodes.join(", ")}`
  }
  const byteMatch = asObject(statement.ByteMatchStatement)
  if (typeof byteMatch.SearchString === "string") {
    const where = positionalConstraints.find((p) => p.value === byteMatch.PositionalConstraint)
    const how = where ? where.label.toLowerCase() : String(byteMatch.PositionalConstraint)
    const text = fromBase64(byteMatch.SearchString)
    return `${fieldLabel(byteMatch.FieldToMatch)} ${how} "${text}"`
  }
  const managed = asObject(statement.ManagedRuleGroupStatement)
  if (typeof managed.Name === "string") {
    return `Managed rule group ${managed.VendorName}/${managed.Name}`
  }
  const not = asObject(statement.NotStatement)
  if (not.Statement !== undefined) {
    return `Not: ${describeStatement(not.Statement)}`
  }
  const and = asObject(statement.AndStatement)
  if (Array.isArray(and.Statements)) return `All of ${and.Statements.length} statements`
  const or = asObject(statement.OrStatement)
  if (Array.isArray(or.Statements)) return `Any of ${or.Statements.length} statements`
  const kind = Object.keys(statement)[0] ?? "Statement"
  return kind.replace(/Statement$/, " statement")
}

/** A new rule's form: the first kind, Block, and the priority after the last rule's. */
export function newRuleForm(rules: WafRule[]): RuleForm {
  const last = rules.at(-1)
  const priority = last ? last.priority + 1 : 0
  return {
    kind: "ipSet",
    name: "",
    priority: String(priority),
    action: "Block",
    countOnly: false,
    ipSetArn: "",
    rateLimit: "100",
    countryCodes: "",
    field: "UriPath",
    headerName: "",
    positional: "STARTS_WITH",
    searchString: "",
    lowercase: false,
    managedGroup: "",
    json: "",
  }
}

/** A rule as indented JSON, for the JSON editor. */
export function ruleJsonText(rule: RuleJson): string {
  return JSON.stringify(rule, null, 2)
}

/**
 * The form for an existing rule: its kind's fields when the form offers its
 * statement as it is, otherwise the JSON editor with the whole rule.
 */
export function ruleFormFor(rule: WafRule, rules: WafRule[]): RuleForm {
  const raw = rule.raw
  const form: RuleForm = {
    ...newRuleForm(rules),
    kind: "json",
    name: rule.name,
    priority: String(rule.priority),
    json: ruleJsonText(raw),
  }
  const action = Object.keys(asObject(raw.Action))[0]
  const offeredAction = ruleActions.find((a) => a === action)
  if (offeredAction) form.action = offeredAction
  // Labels and CAPTCHA settings have no fields in the form, so such a rule stays JSON.
  if (raw.RuleLabels !== undefined || raw.CaptchaConfig !== undefined) return form
  if (raw.ChallengeConfig !== undefined) return form
  const statement = asObject(raw.Statement)
  const kinds = Object.keys(statement)
  if (kinds.length !== 1) return form

  const ipSet = asObject(statement.IPSetReferenceStatement)
  if (offeredAction && typeof ipSet.ARN === "string" && Object.keys(ipSet).length === 1) {
    return { ...form, kind: "ipSet", ipSetArn: ipSet.ARN }
  }
  const rate = asObject(statement.RateBasedStatement)
  const plainRate = rate.AggregateKeyType === "IP" && (rate.EvaluationWindowSec ?? 300) === 300
  if (offeredAction && plainRate && Object.keys(rate).every(isPlainRateMember)) {
    return { ...form, kind: "rate", rateLimit: String(rate.Limit) }
  }
  const geo = asObject(statement.GeoMatchStatement)
  if (offeredAction && Array.isArray(geo.CountryCodes) && Object.keys(geo).length === 1) {
    return { ...form, kind: "geo", countryCodes: geo.CountryCodes.join(", ") }
  }
  const stringForm = stringMatchForm(statement.ByteMatchStatement)
  if (offeredAction && stringForm) {
    return { ...form, kind: "string", ...stringForm }
  }
  const managed = asObject(statement.ManagedRuleGroupStatement)
  const override = asObject(raw.OverrideAction)
  const plainManaged = Object.keys(managed).every((m) => m === "VendorName" || m === "Name")
  if (typeof managed.Name === "string" && plainManaged && raw.Action === undefined) {
    return {
      ...form,
      kind: "managed",
      managedGroup: `${managed.VendorName}/${managed.Name}`,
      countOnly: "Count" in override,
    }
  }
  return form
}

/** Whether a member of a rate-based statement is one the form sets. */
function isPlainRateMember(member: string): boolean {
  return member === "Limit" || member === "AggregateKeyType" || member === "EvaluationWindowSec"
}

/** A string match's fields, when the form offers the statement as it is. */
function stringMatchForm(json: unknown): Partial<RuleForm> | undefined {
  const byteMatch = asObject(json)
  if (typeof byteMatch.SearchString !== "string") return undefined
  if (byteMatch.PreParseTextTransformations !== undefined) return undefined
  const field = asObject(byteMatch.FieldToMatch)
  const fieldNames = Object.keys(field)
  const offeredField = stringFields.find((f) => fieldNames.length === 1 && f.value in field)
  if (!offeredField) return undefined
  const transformations = Array.isArray(byteMatch.TextTransformations)
    ? byteMatch.TextTransformations.map((t) => asObject(t).Type)
    : []
  if (transformations.length !== 1) return undefined
  const transformation = transformations[0]
  if (transformation !== "NONE" && transformation !== "LOWERCASE") return undefined
  const positional = positionalConstraints.find((p) => p.value === byteMatch.PositionalConstraint)
  if (!positional) return undefined
  return {
    field: offeredField.value,
    headerName: String(asObject(field.SingleHeader).Name ?? ""),
    positional: positional.value,
    searchString: fromBase64(byteMatch.SearchString),
    lowercase: transformation === "LOWERCASE",
  }
}

/** The country codes typed, split on commas and spaces, in capitals. */
function parseCountryCodes(text: string): string[] {
  const codes = text.split(/[\s,]+/).filter((code) => code !== "")
  return codes.map((code) => code.toUpperCase())
}

/** The statement the form's kind describes; json has none of its own. */
function statementFor(form: RuleForm): RuleJson {
  switch (form.kind) {
    case "ipSet":
      return { IPSetReferenceStatement: { ARN: form.ipSetArn } }
    case "rate":
      return { RateBasedStatement: { Limit: Number(form.rateLimit), AggregateKeyType: "IP" } }
    case "geo":
      return { GeoMatchStatement: { CountryCodes: parseCountryCodes(form.countryCodes) } }
    case "string":
      return { ByteMatchStatement: stringMatchStatement(form) }
    case "managed": {
      const [vendor, ...name] = form.managedGroup.split("/")
      return { ManagedRuleGroupStatement: { VendorName: vendor, Name: name.join("/") } }
    }
    case "json":
      return {}
  }
}

function stringMatchStatement(form: RuleForm): RuleJson {
  const field =
    form.field === "SingleHeader"
      ? { SingleHeader: { Name: form.headerName.trim() } }
      : { [form.field]: {} }
  return {
    SearchString: toBase64(form.searchString),
    FieldToMatch: field,
    TextTransformations: [{ Priority: 0, Type: form.lowercase ? "LOWERCASE" : "NONE" }],
    PositionalConstraint: form.positional,
  }
}

/**
 * The rule the form describes, on top of base (the rule being edited), so
 * what the form has no field for, such as its visibility settings, stays.
 */
export function buildRule(form: RuleForm, base?: RuleJson): RuleJson {
  if (form.kind === "json") {
    const rule = asObject(JSON.parse(form.json))
    const name = String(rule.Name ?? "")
    return { VisibilityConfig: wafVisibility(name), ...rule }
  }
  const name = form.name.trim()
  const rule: RuleJson = {
    VisibilityConfig: wafVisibility(name),
    ...base,
    Name: name,
    Priority: Number(form.priority),
    Statement: statementFor(form),
  }
  delete rule.Action
  delete rule.OverrideAction
  if (form.kind === "managed") {
    rule.OverrideAction = form.countOnly ? { Count: {} } : { None: {} }
  } else {
    rule.Action = { [form.action]: {} }
  }
  return rule
}

/** Why the form's JSON isn't a rule yet, or undefined when it looks right. */
function jsonProblem(text: string): string | undefined {
  if (text.trim() === "") return "Enter a rule."
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return `Not valid JSON: ${errorMessage(err)}`
  }
  const rule = asObject(parsed)
  if (rule !== parsed) return "A rule is one JSON object."
  if (typeof rule.Name !== "string") return "A rule needs a Name."
  if (typeof rule.Priority !== "number") return "A rule needs a Priority, as a number."
  if (Object.keys(asObject(rule.Statement)).length === 0) return "A rule needs a Statement."
  const hasAction = rule.Action !== undefined || rule.OverrideAction !== undefined
  if (!hasAction) return "A rule needs an Action (or OverrideAction, for a rule group)."
  return undefined
}

/** Why the form's own fields can't make a rule yet, or undefined when they can. */
function fieldsProblem(form: RuleForm): string | undefined {
  if (!wafNamePattern.test(form.name.trim())) {
    return "A name is 1 to 128 letters, digits, hyphens or underscores."
  }
  const priority = Number(form.priority)
  if (form.priority.trim() === "" || !Number.isInteger(priority) || priority < 0) {
    return "The priority is a whole number, 0 or more."
  }
  switch (form.kind) {
    case "ipSet":
      return form.ipSetArn ? undefined : "Pick an IP set."
    case "rate": {
      const limit = Number(form.rateLimit)
      const inRange = limit >= rateLimitRange.min && limit <= rateLimitRange.max
      return Number.isInteger(limit) && inRange
        ? undefined
        : `The limit is a whole number from ${rateLimitRange.min} to ${rateLimitRange.max}.`
    }
    case "geo": {
      const codes = parseCountryCodes(form.countryCodes)
      if (codes.length === 0) return "Enter at least one country code."
      const bad = codes.find((code) => !/^[A-Z]{2}$/.test(code))
      return bad ? `${bad} isn't a two-letter country code, such as US.` : undefined
    }
    case "string":
      if (form.searchString === "") return "Enter the string to look for."
      if (form.field === "SingleHeader" && form.headerName.trim() === "") {
        return "Enter the header's name."
      }
      return undefined
    case "managed":
      return form.managedGroup ? undefined : "Pick a managed rule group."
    case "json":
      return undefined
  }
}

/**
 * Why the form can't be saved, or undefined when it can. Names and
 * priorities must be unique in the web ACL; replacing is the edited rule's name.
 */
export function ruleFormProblem(
  form: RuleForm,
  rules: WafRule[],
  replacing?: string,
): string | undefined {
  const problem = form.kind === "json" ? jsonProblem(form.json) : fieldsProblem(form)
  if (problem) return problem
  const rule = buildRule(form)
  const others = rules.filter((r) => r.name !== replacing)
  if (others.some((r) => r.name === rule.Name)) {
    return `This web ACL already has a rule named ${rule.Name}.`
  }
  const samePriority = others.find((r) => r.priority === rule.Priority)
  if (samePriority) {
    return `Rule ${samePriority.name} already has priority ${rule.Priority}.`
  }
  return undefined
}
