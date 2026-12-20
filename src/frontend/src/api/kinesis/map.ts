// Kinesis Data Streams: its outputs, as they cross in a call, in the shapes
// its console works with. Plain functions, no React, so `just test-web` tests
// them under plain Node.

import type { Jsonified, Kinesis, Lambda } from "../sdk"

/** A stream; times as ISO 8601. Only DescribeStreamSummary fills the counts and settings. */
export type Stream = {
  name: string
  arn: string
  /** CREATING, DELETING, ACTIVE or UPDATING. */
  status: string
  onDemand: boolean
  created?: string
  openShards?: number
  retentionHours?: number
  /** Encrypted with KMS, and the key. */
  encrypted?: boolean
  keyId?: string
  consumers?: number
}

/** A stream from DescribeStreamSummary, or from the fewer fields ListStreams gives. */
export function stream(s: Partial<Jsonified<Kinesis.StreamDescriptionSummary>>): Stream {
  return {
    name: s.StreamName ?? "",
    arn: s.StreamARN ?? "",
    status: s.StreamStatus ?? "",
    onDemand: s.StreamModeDetails?.StreamMode === "ON_DEMAND",
    ...(s.StreamCreationTimestamp !== undefined && { created: s.StreamCreationTimestamp }),
    ...(s.OpenShardCount !== undefined && { openShards: s.OpenShardCount }),
    ...(s.RetentionPeriodHours !== undefined && { retentionHours: s.RetentionPeriodHours }),
    ...(s.EncryptionType !== undefined && { encrypted: s.EncryptionType === "KMS" }),
    ...(s.KeyId && { keyId: s.KeyId }),
    ...(s.ConsumerCount !== undefined && { consumers: s.ConsumerCount }),
  }
}

/** Whether a stream is changing (creating, resharding), so its page polls. */
export function streamChanging(s: Stream): boolean {
  return s.status !== "ACTIVE"
}

/** An enhanced fan-out consumer. */
export type Consumer = { name: string; arn: string; status: string; created?: string }

export function consumer(c: Jsonified<Kinesis.Consumer>): Consumer {
  return {
    name: c.ConsumerName ?? "",
    arn: c.ConsumerARN ?? "",
    status: c.ConsumerStatus ?? "",
    ...(c.ConsumerCreationTimestamp !== undefined && { created: c.ConsumerCreationTimestamp }),
  }
}

/** A Lambda function reading the stream, through an event source mapping. */
export type StreamTrigger = {
  uuid: string
  /** The function's name, from its ARN. */
  functionName: string
  /** Enabled, Creating, Disabled, … */
  state: string
  startingPosition?: string
  batchSize?: number
}

export function streamTrigger(m: Jsonified<Lambda.EventSourceMappingConfiguration>): StreamTrigger {
  const arn = m.FunctionArn ?? ""
  return {
    uuid: m.UUID ?? "",
    functionName: arn.slice(arn.lastIndexOf(":") + 1),
    state: m.State ?? "",
    ...(m.StartingPosition && { startingPosition: m.StartingPosition }),
    ...(m.BatchSize !== undefined && { batchSize: m.BatchSize }),
  }
}

/** A retention in hours for people: "24 hours", "7 days". */
export function retentionLabel(hours: number): string {
  if (hours % 24 === 0 && hours >= 48) return `${hours / 24} days`
  return hours === 1 ? "1 hour" : `${hours} hours`
}

/** Kinesis' bounds on retention: a day to a year, in hours. */
export const retentionBounds = { min: 24, max: 8760 }
