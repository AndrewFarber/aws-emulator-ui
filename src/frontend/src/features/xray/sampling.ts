// Sampling rules: the create and edit form's fields, what's wrong with them,
// and the input X-Ray takes. Plain functions, no React, so `just test-web`
// tests them under plain Node. The fields are X-Ray's:
// https://docs.aws.amazon.com/xray/latest/devguide/xray-console-sampling.html

import type { Jsonified, XRay } from "../../api/sdk.ts"
import type { Pair, XRaySamplingRule } from "../../api/xray/client.ts"

/** The rule X-Ray applies when no other matches; only its reservoir and rate can change. */
export const defaultRuleName = "Default"

/** Whether a rule is X-Ray's Default rule, which can't be deleted. */
export function isDefaultRule(rule: { name: string }): boolean {
  return rule.name === defaultRuleName
}

/** The form's fields, as typed. The rate is a percentage here, as AWS's console shows it. */
export type RuleForm = {
  name: string
  priority: string
  reservoir: string
  ratePercent: string
  serviceName: string
  serviceType: string
  host: string
  method: string
  urlPath: string
  resourceArn: string
  attributes: Pair[]
}

/** A new rule's fields: every matcher "*", so it matches every request. */
export function newRuleForm(): RuleForm {
  return {
    name: "",
    priority: "1000",
    reservoir: "1",
    ratePercent: "5",
    serviceName: "*",
    serviceType: "*",
    host: "*",
    method: "*",
    urlPath: "*",
    resourceArn: "*",
    attributes: [],
  }
}

/** A rate (0 to 1) as a percentage, without floating-point noise: 0.05 is "5". */
export function ratePercent(rate: number): string {
  return String(Number((rate * 100).toFixed(4)))
}

/** An existing rule's fields, to edit. */
export function ruleForm(rule: XRaySamplingRule): RuleForm {
  return {
    name: rule.name,
    priority: String(rule.priority),
    reservoir: String(rule.reservoir),
    ratePercent: ratePercent(rule.rate),
    serviceName: rule.serviceName,
    serviceType: rule.serviceType,
    host: rule.host,
    method: rule.method,
    urlPath: rule.urlPath,
    resourceArn: rule.resourceArn,
    attributes: rule.attributes,
  }
}

/** A matcher's longest value, as X-Ray's model allows. */
const matcherLimits: { field: keyof RuleForm; label: string; max: number }[] = [
  { field: "serviceName", label: "Service name", max: 64 },
  { field: "serviceType", label: "Service type", max: 64 },
  { field: "host", label: "Host", max: 64 },
  { field: "method", label: "HTTP method", max: 10 },
  { field: "urlPath", label: "URL path", max: 128 },
  { field: "resourceArn", label: "Resource ARN", max: 500 },
]

/** Whether text is a whole number from min to max. */
function isWhole(text: string, min: number, max: number): boolean {
  const value = Number(text.trim())
  return text.trim() !== "" && Number.isInteger(value) && value >= min && value <= max
}

/**
 * What's wrong with the form, in sentences; none when it can be saved. The
 * Default rule's name, priority and matchers can't change, so they aren't checked.
 */
export function ruleProblems(form: RuleForm, isDefault: boolean): string[] {
  const problems: string[] = []
  if (!isDefault) {
    const name = form.name.trim()
    if (name.length < 1 || name.length > 32) problems.push("A name is 1 to 32 characters.")
    if (!isWhole(form.priority, 1, 9999)) problems.push("Priority is a whole number, 1 to 9999.")
  }
  if (!isWhole(form.reservoir, 0, Number.MAX_SAFE_INTEGER)) {
    problems.push("Reservoir is a whole number, 0 or more.")
  }
  const rate = Number(form.ratePercent.trim())
  if (form.ratePercent.trim() === "" || !(rate >= 0 && rate <= 100)) {
    problems.push("Rate is a percentage, 0 to 100.")
  }
  if (!isDefault) {
    for (const { field, label, max } of matcherLimits) {
      const value = String(form[field]).trim()
      if (value.length < 1 || value.length > max) {
        problems.push(`${label} is 1 to ${max} characters; * matches anything.`)
      }
    }
    if (form.attributes.length > 5) problems.push("A rule has at most 5 attributes.")
    for (const { key, value } of form.attributes) {
      const k = key.trim()
      if (k.length < 1 || k.length > 32 || value.length < 1 || value.length > 32) {
        problems.push("An attribute's key and value are each 1 to 32 characters.")
        break
      }
    }
    const keys = form.attributes.map((a) => a.key.trim())
    if (new Set(keys).size !== keys.length) problems.push("Attribute keys must differ.")
  }
  return problems
}

/** The form's rate as X-Ray takes it: a fraction from 0 to 1. */
function rate(form: RuleForm): number {
  return Number(form.ratePercent.trim()) / 100
}

function attributes(form: RuleForm): Record<string, string> {
  return Object.fromEntries(form.attributes.map((a) => [a.key.trim(), a.value]))
}

/** A new rule, as CreateSamplingRule takes it. */
export function newRule(form: RuleForm): Jsonified<XRay.SamplingRule> {
  return {
    RuleName: form.name.trim(),
    Priority: Number(form.priority.trim()),
    ReservoirSize: Number(form.reservoir.trim()),
    FixedRate: rate(form),
    ServiceName: form.serviceName.trim(),
    ServiceType: form.serviceType.trim(),
    Host: form.host.trim(),
    HTTPMethod: form.method.trim(),
    URLPath: form.urlPath.trim(),
    ResourceARN: form.resourceArn.trim(),
    Version: 1,
    ...(form.attributes.length > 0 ? { Attributes: attributes(form) } : {}),
  }
}

/** A rule's edit, as UpdateSamplingRule takes it; the Default rule's only reservoir and rate. */
export function ruleUpdate(
  form: RuleForm,
  isDefault: boolean,
): Jsonified<XRay.SamplingRuleUpdate> {
  const reservoirAndRate = {
    ReservoirSize: Number(form.reservoir.trim()),
    FixedRate: rate(form),
  }
  if (isDefault) {
    return { RuleName: defaultRuleName, ...reservoirAndRate }
  }
  return {
    RuleName: form.name.trim(),
    Priority: Number(form.priority.trim()),
    ...reservoirAndRate,
    ServiceName: form.serviceName.trim(),
    ServiceType: form.serviceType.trim(),
    Host: form.host.trim(),
    HTTPMethod: form.method.trim(),
    URLPath: form.urlPath.trim(),
    ResourceARN: form.resourceArn.trim(),
    // Sent even when empty, so removing the last attribute removes it.
    Attributes: attributes(form),
  }
}

/**
 * What a rule matches, in short: its matchers that aren't "*", as
 * "service checkout · POST /cart"; "everything" when all are.
 */
export function ruleMatches(rule: XRaySamplingRule): string {
  const parts: string[] = []
  if (rule.serviceName !== "*") parts.push(`service ${rule.serviceName}`)
  if (rule.serviceType !== "*") parts.push(`type ${rule.serviceType}`)
  if (rule.host !== "*") parts.push(`host ${rule.host}`)
  const method = rule.method === "*" ? "" : rule.method
  const path = rule.urlPath === "*" ? "" : rule.urlPath
  const request = [method, path].filter((part) => part !== "").join(" ")
  if (request) parts.push(request)
  if (rule.resourceArn !== "*") parts.push(rule.resourceArn)
  for (const a of rule.attributes) parts.push(`${a.key}=${a.value}`)
  return parts.length > 0 ? parts.join(" · ") : "everything"
}
