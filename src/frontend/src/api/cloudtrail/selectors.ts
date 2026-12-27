// What a trail records, in the console: its event selectors, basic or
// advanced, as a form and back. Plain functions, no React, so `just test-frontend`
// tests them under plain Node.

import type { CloudTrail, Jsonified } from "../sdk"

/** Which calls a basic event selector records: every call, reads only or writes only. */
export type ReadWrite = "All" | "ReadOnly" | "WriteOnly"

/** One basic event selector, as the console shows it. */
export type BasicSelector = {
  readWrite: ReadWrite
  management: boolean
  /** S3 data events: "bucket/prefix" each, or "*" for every bucket. */
  s3: string[]
  /** Lambda data events: function ARNs, or "*" for every function. */
  lambda: string[]
  /** Data events of other types, which only advanced selectors usually set. */
  other: { type: string; values: string[] }[]
}

/** A trail's event selectors: basic ones, or advanced ones as JSON. */
export type RecordedEvents =
  | { kind: "basic"; selectors: BasicSelector[] }
  | { kind: "advanced"; json: string }

const s3Type = "AWS::S3::Object"
const lambdaType = "AWS::Lambda::Function"
const s3Prefix = "arn:aws:s3:::"
/** The value that means every bucket, or every function. */
const allS3 = "arn:aws:s3"
const allLambda = "arn:aws:lambda"

/** An S3 data resource's value as "bucket/prefix", or "*" for every bucket. */
function s3Line(value: string): string {
  if (value === allS3 || value === `${allS3}:::`) {
    return "*"
  }
  return value.startsWith(s3Prefix) ? value.slice(s3Prefix.length) : value
}

function lambdaLine(value: string): string {
  return value === allLambda ? "*" : value
}

function readWriteOf(value: string | undefined): ReadWrite {
  return value === "ReadOnly" || value === "WriteOnly" ? value : "All"
}

/** A trail's event selectors, from GetEventSelectors. */
export function toRecordedEvents(
  output: Jsonified<CloudTrail.GetEventSelectorsResponse>,
): RecordedEvents {
  const advanced = output.AdvancedEventSelectors ?? []
  if (advanced.length > 0) {
    return { kind: "advanced", json: JSON.stringify(advanced, null, 2) }
  }
  const selectors = (output.EventSelectors ?? []).map((s): BasicSelector => {
    const resources = s.DataResources ?? []
    const valuesOf = (type: string) =>
      resources.filter((r) => r.Type === type).flatMap((r) => r.Values ?? [])
    return {
      readWrite: readWriteOf(s.ReadWriteType),
      // AWS's default: a selector records management events unless it says not to.
      management: s.IncludeManagementEvents ?? true,
      s3: valuesOf(s3Type).map(s3Line),
      lambda: valuesOf(lambdaType).map(lambdaLine),
      other: resources
        .filter((r) => r.Type !== s3Type && r.Type !== lambdaType)
        .map((r) => ({ type: r.Type ?? "", values: r.Values ?? [] })),
    }
  })
  return { kind: "basic", selectors }
}

/** The edit form for basic selectors: one selector, its data events one per line. */
export type SelectorForm = {
  readWrite: ReadWrite
  management: boolean
  s3: string
  lambda: string
}

/** The form for a trail's selectors: its first basic one, or AWS's default when it has none. */
export function selectorFormOf(recorded: RecordedEvents): SelectorForm {
  const first = recorded.kind === "basic" ? recorded.selectors[0] : undefined
  if (!first) {
    return { readWrite: "All", management: true, s3: "", lambda: "" }
  }
  return {
    readWrite: first.readWrite,
    management: first.management,
    s3: first.s3.join("\n"),
    lambda: first.lambda.join("\n"),
  }
}

/** A text area's lines, trimmed, without the empty ones. */
function lines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
}

/** An S3 line's data resource value: a bucket alone gets "/" (every object in it). */
function s3Value(line: string): string | undefined {
  if (line === "*") {
    return allS3
  }
  const [bucket, ...rest] = line.split("/")
  if (!bucket || /\s/.test(line)) {
    return undefined
  }
  return `${s3Prefix}${bucket}/${rest.join("/")}`
}

function lambdaValue(line: string): string | undefined {
  if (line === "*") {
    return allLambda
  }
  return line.startsWith("arn:aws:lambda:") && !/\s/.test(line) ? line : undefined
}

/** PutEventSelectors' one basic selector from the form, or what's wrong with it. */
export function toEventSelectors(
  form: SelectorForm,
): { selectors: Jsonified<CloudTrail.EventSelector>[] } | { error: string } {
  const s3Lines = lines(form.s3)
  const lambdaLines = lines(form.lambda)
  const badS3 = s3Lines.filter((line) => s3Value(line) === undefined)
  if (badS3.length > 0) {
    return { error: `Not a bucket or bucket/prefix: ${badS3.join(", ")}` }
  }
  const badLambda = lambdaLines.filter((line) => lambdaValue(line) === undefined)
  if (badLambda.length > 0) {
    return { error: `Not a function ARN or *: ${badLambda.join(", ")}` }
  }
  const dataResources: Jsonified<CloudTrail.DataResource>[] = []
  if (s3Lines.length > 0) {
    dataResources.push({ Type: s3Type, Values: s3Lines.map((line) => s3Value(line) ?? "") })
  }
  if (lambdaLines.length > 0) {
    dataResources.push({
      Type: lambdaType,
      Values: lambdaLines.map((line) => lambdaValue(line) ?? ""),
    })
  }
  return {
    selectors: [
      {
        ReadWriteType: form.readWrite,
        IncludeManagementEvents: form.management,
        DataResources: dataResources,
      },
    ],
  }
}

/** Advanced selectors typed as JSON: a list with FieldSelectors in each, or what's wrong. */
export function parseAdvancedSelectors(
  text: string,
): { selectors: Jsonified<CloudTrail.AdvancedEventSelector>[] } | { error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return { error: `Not JSON: ${err instanceof Error ? err.message : String(err)}` }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { error: "Advanced selectors are a list of one or more selectors." }
  }
  for (const selector of parsed) {
    const fields = (selector as { FieldSelectors?: unknown } | null)?.FieldSelectors
    if (!Array.isArray(fields) || fields.length === 0) {
      return { error: "Each selector needs FieldSelectors: a list of one or more fields." }
    }
  }
  return { selectors: parsed as Jsonified<CloudTrail.AdvancedEventSelector>[] }
}

/** How a selector's read/write setting reads in the console. */
export function readWriteLabel(readWrite: ReadWrite): string {
  if (readWrite === "ReadOnly") {
    return "Reads only"
  }
  if (readWrite === "WriteOnly") {
    return "Writes only"
  }
  return "Reads and writes"
}
