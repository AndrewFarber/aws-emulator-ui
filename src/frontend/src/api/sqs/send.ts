// SQS: what the console sends, from what a person typed: message attributes,
// deduplication IDs and copies in batches. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

import type { Jsonified, SQS } from "../sdk"

/** A message attribute's data types, as SendMessage takes them. */
export const attributeTypes = ["String", "Number", "Binary"] as const
export type AttributeType = (typeof attributeTypes)[number]

/** One message attribute as typed: a Binary one's value is base64. */
export type AttributeRow = { name: string; dataType: AttributeType; value: string }

/** The most message attributes SQS takes on one message. */
export const maxMessageAttributes = 10

/** The most copies "Send copies" sends at once. */
export const maxCopies = 100

/** The most entries one SendMessageBatch takes. */
const batchLimit = 10

/** What sending a message takes, beyond the queue: everything but the body is optional. */
export type OutgoingMessage = {
  body: string
  delaySeconds?: number
  groupId?: string
  deduplicationId?: string
  attributes?: Record<string, Jsonified<SQS.MessageAttributeValue>>
}

/** Names SQS keeps for itself: an attribute name can't start with them, in any case. */
const reservedPrefixes = ["aws.", "amazon."]

/** A name of letters, digits, underscores, hyphens and periods, up to 256 characters. */
const attributeName = /^[A-Za-z0-9_.-]{1,256}$/

/** Base64: groups of four characters, the last padded with = as needed. */
const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

/** Why the attributes can't be sent, or undefined when they can. */
export function attributeRowsProblem(rows: AttributeRow[]): string | undefined {
  if (rows.length > maxMessageAttributes) {
    return `A message takes at most ${maxMessageAttributes} attributes.`
  }
  const names = rows.map((row) => row.name.trim())
  if (names.some((name) => name === "")) return "Every attribute needs a name."
  if (new Set(names).size !== names.length) return "Attribute names must differ."
  for (const name of names) {
    if (!attributeName.test(name) || name.startsWith(".") || name.endsWith(".")) {
      return `"${name}" isn't a valid name: use letters, digits, _ - and . (not at either end).`
    }
    if (name.includes("..")) return `"${name}" has two periods in a row.`
    if (reservedPrefixes.some((prefix) => name.toLowerCase().startsWith(prefix))) {
      return `"${name}" starts with a prefix SQS keeps for itself.`
    }
  }
  for (const row of rows) {
    const name = row.name.trim()
    if (row.value === "") return `${name} needs a value.`
    if (row.dataType === "Number" && !Number.isFinite(Number(row.value.trim()))) {
      return `${name} is a Number, so its value must be a number.`
    }
    if (row.dataType === "Binary" && !base64.test(row.value.trim())) {
      return `${name} is Binary, so its value must be base64.`
    }
  }
  return undefined
}

/** Attributes as SendMessage takes them: a String or Number as text, a Binary one as base64. */
export function messageAttributes(
  rows: AttributeRow[],
): Record<string, Jsonified<SQS.MessageAttributeValue>> {
  return Object.fromEntries(
    rows.map((row) => [
      row.name.trim(),
      row.dataType === "Binary"
        ? { DataType: row.dataType, BinaryValue: row.value.trim() }
        : { DataType: row.dataType, StringValue: row.value },
    ]),
  )
}

/**
 * Whether a send to this queue needs a deduplication ID: a FIFO queue without
 * content-based deduplication refuses a message without one.
 */
export function needsDeduplicationId(fifo: boolean, contentBasedDeduplication: boolean): boolean {
  return fifo && !contentBasedDeduplication
}

/** What SendMessage and a batch entry share: the message; members left empty stay out. */
function messageMembers(outgoing: OutgoingMessage) {
  const attributes = outgoing.attributes ?? {}
  return {
    MessageBody: outgoing.body,
    ...(outgoing.delaySeconds ? { DelaySeconds: outgoing.delaySeconds } : {}),
    ...(outgoing.groupId ? { MessageGroupId: outgoing.groupId } : {}),
    ...(outgoing.deduplicationId ? { MessageDeduplicationId: outgoing.deduplicationId } : {}),
    ...(Object.keys(attributes).length > 0 ? { MessageAttributes: attributes } : {}),
  }
}

/** A message as SendMessage takes it. */
export function sendInput(
  url: string,
  outgoing: OutgoingMessage,
): Jsonified<SQS.SendMessageRequest> {
  return { QueueUrl: url, ...messageMembers(outgoing) }
}

/**
 * Copies of one message as SendMessageBatch entries, 10 to a batch. A copy for a
 * FIFO queue (one with a group) gets a deduplication ID of its own, or SQS would
 * deliver only the first: the typed ID with the copy's number, or a new one.
 */
export function copyEntries(
  outgoing: OutgoingMessage,
  copies: number,
  newId: () => string,
): Jsonified<SQS.SendMessageBatchRequestEntry>[][] {
  const entries: Jsonified<SQS.SendMessageBatchRequestEntry>[] = []
  for (let copy = 1; copy <= copies; copy++) {
    const deduplicationId = outgoing.groupId
      ? outgoing.deduplicationId
        ? `${outgoing.deduplicationId}-${copy}`
        : newId()
      : undefined
    entries.push({
      Id: String((copy - 1) % batchLimit),
      ...messageMembers({ ...outgoing, deduplicationId }),
    })
  }
  const batches: Jsonified<SQS.SendMessageBatchRequestEntry>[][] = []
  for (let start = 0; start < entries.length; start += batchLimit) {
    batches.push(entries.slice(start, start + batchLimit))
  }
  return batches
}

/** Why the number of copies can't be sent, or undefined when it can. */
export function copiesProblem(text: string): string | undefined {
  const copies = Number(text)
  if (!Number.isInteger(copies) || copies < 1 || copies > maxCopies) {
    return `Send 1 to ${maxCopies} copies.`
  }
  return undefined
}

/** A batch's failed entries, one line each: its code and SQS's message. */
export function batchFailures(
  outputs: { Failed?: Jsonified<SQS.BatchResultErrorEntry>[] | undefined }[],
): string[] {
  return outputs.flatMap((output) =>
    (output.Failed ?? []).map((failure) =>
      failure.Message ? `${failure.Code}: ${failure.Message}` : (failure.Code ?? "Failed"),
    ),
  )
}
