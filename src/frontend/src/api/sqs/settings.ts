// SQS: a queue's settings as the console's forms hold them, and the attributes
// CreateQueue and SetQueueAttributes take from them. Plain functions, no React,
// so `just test-frontend` tests them under plain Node.

import type { Pair } from "@/components/pairs"
import type { SQS } from "../sdk"
import type { QueueSettings } from "./client"

/** Queue attributes as CreateQueue and SetQueueAttributes take them: every value is text. */
export type QueueAttributes = Partial<Record<SQS.QueueAttributeName, string>>

/**
 * A queue's settings as typed. A number left empty keeps SQS's default (on
 * create) or isn't changed; the dead-letter queue is a queue's name, empty for none.
 */
export type SettingsForm = {
  visibilityTimeout: string
  retentionSeconds: string
  delaySeconds: string
  maximumMessageSize: string
  receiveWaitSeconds: string
  contentBasedDeduplication: boolean
  deadLetterQueue: string
  maxReceiveCount: string
  /** JSON, or empty for none; only Edit settings shows these two. */
  policy: string
  redriveAllowPolicy: string
}

/** The numbers a queue's settings hold. */
export type NumberSetting =
  | "visibilityTimeout"
  | "retentionSeconds"
  | "delaySeconds"
  | "maximumMessageSize"
  | "receiveWaitSeconds"

/** Each number's attribute, label, range and SQS's default, as AWS documents them. */
export const numberSettings: {
  key: NumberSetting
  attribute: SQS.QueueAttributeName
  label: string
  unit: string
  min: number
  max: number
  awsDefault: number
}[] = [
  {
    key: "visibilityTimeout",
    attribute: "VisibilityTimeout",
    label: "Visibility timeout",
    unit: "seconds",
    min: 0,
    max: 43_200,
    awsDefault: 30,
  },
  {
    key: "retentionSeconds",
    attribute: "MessageRetentionPeriod",
    label: "Message retention",
    unit: "seconds",
    min: 60,
    max: 1_209_600,
    awsDefault: 345_600,
  },
  {
    key: "delaySeconds",
    attribute: "DelaySeconds",
    label: "Delivery delay",
    unit: "seconds",
    min: 0,
    max: 900,
    awsDefault: 0,
  },
  {
    key: "maximumMessageSize",
    attribute: "MaximumMessageSize",
    label: "Maximum message size",
    unit: "bytes",
    min: 1_024,
    max: 1_048_576,
    awsDefault: 1_048_576,
  },
  {
    key: "receiveWaitSeconds",
    attribute: "ReceiveMessageWaitTimeSeconds",
    label: "Receive message wait time",
    unit: "seconds",
    min: 0,
    max: 20,
    awsDefault: 0,
  },
]

/** How many receives a redrive policy allows before a message moves to the dead-letter queue. */
export const maxReceiveLimits = { min: 1, max: 1_000 }

/** What a new queue's dead-letter queue starts with: AWS's console suggests 10. */
const defaultMaxReceiveCount = "10"

/** The form Create queue opens with: every number empty, so SQS's defaults apply. */
export const newQueueSettings: SettingsForm = {
  visibilityTimeout: "",
  retentionSeconds: "",
  delaySeconds: "",
  maximumMessageSize: "",
  receiveWaitSeconds: "",
  contentBasedDeduplication: false,
  deadLetterQueue: "",
  maxReceiveCount: defaultMaxReceiveCount,
  policy: "",
  redriveAllowPolicy: "",
}

/** The form Edit settings opens with: the queue's settings as they are. */
export function settingsForm(settings: QueueSettings): SettingsForm {
  return {
    visibilityTimeout: String(settings.visibilityTimeout),
    retentionSeconds: String(settings.retentionSeconds),
    delaySeconds: String(settings.delaySeconds),
    maximumMessageSize: String(settings.maximumMessageSize),
    receiveWaitSeconds: String(settings.receiveWaitSeconds),
    contentBasedDeduplication: settings.contentBasedDeduplication,
    deadLetterQueue: settings.deadLetter?.name ?? "",
    maxReceiveCount: settings.deadLetter
      ? String(settings.deadLetter.maxReceiveCount)
      : defaultMaxReceiveCount,
    policy: settings.policy ?? "",
    redriveAllowPolicy: settings.redriveAllowPolicy ?? "",
  }
}

/** A number with its thousands grouped, as the form's messages write it: "43,200". */
function grouped(value: number): string {
  return value.toLocaleString("en-US")
}

/** Whether text is a whole number within a range. */
function isWithin(text: string, min: number, max: number): boolean {
  const value = Number(text)
  return text.trim() !== "" && Number.isInteger(value) && value >= min && value <= max
}

/** Whether text is empty or parses as JSON. */
function isJsonOrEmpty(text: string): boolean {
  if (text.trim() === "") return true
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** What's wrong with each field of the form, by its key. */
export type SettingsProblems = Partial<Record<keyof SettingsForm, string>>

/**
 * What's wrong with each field, by its key; empty when the form can be saved.
 * With saved (Edit settings), a number left as the queue has it is never wrong.
 */
export function settingsProblems(form: SettingsForm, saved?: SettingsForm): SettingsProblems {
  const problems: SettingsProblems = {}
  for (const setting of numberSettings) {
    const text = form[setting.key]
    const unchanged = saved !== undefined && text === saved[setting.key]
    if (text.trim() !== "" && !unchanged && !isWithin(text, setting.min, setting.max)) {
      const range = `${grouped(setting.min)} to ${grouped(setting.max)}`
      problems[setting.key] = `A whole number from ${range} ${setting.unit}.`
    }
  }
  if (
    form.deadLetterQueue !== "" &&
    !isWithin(form.maxReceiveCount, maxReceiveLimits.min, maxReceiveLimits.max)
  ) {
    problems.maxReceiveCount = `A whole number from ${maxReceiveLimits.min} to ${maxReceiveLimits.max}.`
  }
  if (!isJsonOrEmpty(form.policy)) problems.policy = "The access policy isn't valid JSON."
  if (!isJsonOrEmpty(form.redriveAllowPolicy)) {
    problems.redriveAllowPolicy = "The redrive allow policy isn't valid JSON."
  }
  return problems
}

/** A redrive policy's JSON text: the dead-letter queue's ARN and the receives before a move. */
export function redrivePolicy(deadLetterArn: string, maxReceiveCount: string): string {
  return JSON.stringify({
    deadLetterTargetArn: deadLetterArn,
    maxReceiveCount: Number(maxReceiveCount),
  })
}

/** JSON text without its layout, so two ways of writing the same document compare equal. */
function compactJson(text: string): string {
  if (text.trim() === "") return ""
  try {
    return JSON.stringify(JSON.parse(text))
  } catch {
    return text.trim()
  }
}

/**
 * A new queue's attributes: FIFO when asked, each number that was typed, the
 * dead-letter queue when one was chosen (deadLetterArn is its ARN, looked up).
 */
export function createAttributes(
  form: SettingsForm,
  fifo: boolean,
  deadLetterArn: string | undefined,
): QueueAttributes {
  const attributes: QueueAttributes = {}
  if (fifo) attributes.FifoQueue = "true"
  if (fifo && form.contentBasedDeduplication) attributes.ContentBasedDeduplication = "true"
  for (const setting of numberSettings) {
    const text = form[setting.key].trim()
    if (text !== "") attributes[setting.attribute] = String(Number(text))
  }
  if (form.deadLetterQueue !== "" && deadLetterArn) {
    attributes.RedrivePolicy = redrivePolicy(deadLetterArn, form.maxReceiveCount)
  }
  if (form.policy.trim() !== "") attributes.Policy = compactJson(form.policy)
  if (form.redriveAllowPolicy.trim() !== "") {
    attributes.RedriveAllowPolicy = compactJson(form.redriveAllowPolicy)
  }
  return attributes
}

/** Whether the dead-letter queue, or the receives before a move, changed. */
export function deadLetterChanged(saved: SettingsForm, next: SettingsForm): boolean {
  if (saved.deadLetterQueue !== next.deadLetterQueue) return true
  if (next.deadLetterQueue === "") return false
  return Number(saved.maxReceiveCount) !== Number(next.maxReceiveCount)
}

/**
 * Only the attributes that changed, for SetQueueAttributes. An emptied JSON
 * field, or no dead-letter queue, sends an empty value, which removes it.
 * deadLetterArn is the next dead-letter queue's ARN, looked up.
 */
export function changedAttributes(
  saved: SettingsForm,
  next: SettingsForm,
  fifo: boolean,
  deadLetterArn: string | undefined,
): QueueAttributes {
  const attributes: QueueAttributes = {}
  for (const setting of numberSettings) {
    const text = next[setting.key].trim()
    if (text !== "" && Number(text) !== Number(saved[setting.key])) {
      attributes[setting.attribute] = String(Number(text))
    }
  }
  if (fifo && saved.contentBasedDeduplication !== next.contentBasedDeduplication) {
    attributes.ContentBasedDeduplication = String(next.contentBasedDeduplication)
  }
  if (deadLetterChanged(saved, next)) {
    attributes.RedrivePolicy =
      next.deadLetterQueue !== "" && deadLetterArn
        ? redrivePolicy(deadLetterArn, next.maxReceiveCount)
        : ""
  }
  if (compactJson(saved.policy) !== compactJson(next.policy)) {
    attributes.Policy = compactJson(next.policy)
  }
  if (compactJson(saved.redriveAllowPolicy) !== compactJson(next.redriveAllowPolicy)) {
    attributes.RedriveAllowPolicy = compactJson(next.redriveAllowPolicy)
  }
  return attributes
}

/** A key and its value: one tag (components/pairs.ts). */
export type { Pair }

/** A queue's tags as pairs, sorted by key, for the tags form. */
export function tagPairs(tags: Record<string, string>): Pair[] {
  return Object.entries(tags)
    .map(([key, value]) => ({ key, value }))
    .sort((a, b) => a.key.localeCompare(b.key))
}

/** Tags as a record, their keys trimmed: how CreateQueue and TagQueue take them. */
export function tagRecord(pairs: Pair[]): Record<string, string> {
  return Object.fromEntries(pairs.map((pair) => [pair.key.trim(), pair.value]))
}

/** What saving the tags form takes: TagQueue for what's new or changed, UntagQueue for the rest. */
export function tagChanges(
  saved: Pair[],
  next: Pair[],
): { set: Record<string, string>; remove: string[] } {
  const before = tagRecord(saved)
  const after = tagRecord(next)
  const set = Object.fromEntries(Object.entries(after).filter(([key, v]) => before[key] !== v))
  const remove = Object.keys(before).filter((key) => !(key in after))
  return { set, remove }
}
