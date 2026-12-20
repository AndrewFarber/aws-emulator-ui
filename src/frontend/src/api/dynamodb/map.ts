// DynamoDB: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-web` tests them under
// plain Node.

import type { Pair } from "../../components/pairs"
import type { DynamoDB, Jsonified } from "../sdk"
import type { KeyAttribute, KeySchema } from "./search"

/** A table's global or local secondary index. */
export type TableIndex = {
  name: string
  kind: "global" | "local"
  keys: KeySchema
  /** ALL, KEYS_ONLY or INCLUDE. */
  projection: string
  /** With INCLUDE, the other attributes it holds. */
  included: string[]
  /** A global index's status: CREATING, ACTIVE, UPDATING or DELETING. */
  status?: string
}

/** A table as DescribeTable describes it; times as ISO 8601. */
export type Table = {
  name: string
  arn: string
  /** CREATING, UPDATING, DELETING, ACTIVE, … */
  status: string
  keys: KeySchema
  indexes: TableIndex[]
  /** PAY_PER_REQUEST (on demand) or PROVISIONED. */
  billingMode: string
  readCapacity?: number
  writeCapacity?: number
  /** Its stream's view type (NEW_AND_OLD_IMAGES, …) while it has one. */
  streamViewType?: string
  streamArn?: string
  deletionProtection: boolean
  /** As DynamoDB reports them: AWS updates them about every six hours, this release never. */
  itemCount: number
  sizeBytes: number
  created?: string
}

/** A key attribute's type, from the table's attribute definitions; a string when unlisted. */
function keyAttribute(
  name: string,
  definitions: Jsonified<DynamoDB.AttributeDefinition>[],
): KeyAttribute {
  const type = definitions.find((d) => d.AttributeName === name)?.AttributeType
  return { name, type: type === "N" || type === "B" ? type : "S" }
}

/** A key schema's partition (HASH) and sort (RANGE) keys, with their types. */
export function keySchema(
  elements: Jsonified<DynamoDB.KeySchemaElement>[] | undefined,
  definitions: Jsonified<DynamoDB.AttributeDefinition>[],
): KeySchema {
  const named = (role: "HASH" | "RANGE") =>
    elements?.find((element) => element.KeyType === role)?.AttributeName
  const partition = named("HASH") ?? ""
  const sort = named("RANGE")
  return {
    partition: keyAttribute(partition, definitions),
    ...(sort !== undefined && { sort: keyAttribute(sort, definitions) }),
  }
}

/** A key's attribute names: the partition key, then the sort key. */
export function keyNames(keys: KeySchema): string[] {
  return keys.sort ? [keys.partition.name, keys.sort.name] : [keys.partition.name]
}

export function table(description: Jsonified<DynamoDB.TableDescription>): Table {
  const definitions = description.AttributeDefinitions ?? []
  const index = (
    kind: "global" | "local",
    i: Jsonified<DynamoDB.GlobalSecondaryIndexDescription>,
  ): TableIndex => ({
    name: i.IndexName ?? "",
    kind,
    keys: keySchema(i.KeySchema, definitions),
    projection: i.Projection?.ProjectionType ?? "ALL",
    included: i.Projection?.NonKeyAttributes ?? [],
    ...(i.IndexStatus !== undefined && { status: i.IndexStatus }),
  })
  const stream = description.StreamSpecification
  const throughput = description.ProvisionedThroughput
  const billingMode = description.BillingModeSummary?.BillingMode ?? "PROVISIONED"
  return {
    name: description.TableName ?? "",
    arn: description.TableArn ?? "",
    status: description.TableStatus ?? "",
    keys: keySchema(description.KeySchema, definitions),
    indexes: [
      ...(description.GlobalSecondaryIndexes ?? []).map((i) => index("global", i)),
      ...(description.LocalSecondaryIndexes ?? []).map((i) => index("local", i)),
    ],
    billingMode,
    ...(billingMode === "PROVISIONED" && {
      readCapacity: throughput?.ReadCapacityUnits ?? 0,
      writeCapacity: throughput?.WriteCapacityUnits ?? 0,
    }),
    ...(stream?.StreamEnabled && {
      streamViewType: stream.StreamViewType ?? "",
      streamArn: description.LatestStreamArn ?? "",
    }),
    deletionProtection: description.DeletionProtectionEnabled ?? false,
    itemCount: description.ItemCount ?? 0,
    sizeBytes: description.TableSizeBytes ?? 0,
    ...(description.CreationDateTime !== undefined && { created: description.CreationDateTime }),
  }
}

/** Whether a table is changing (creating, updating, deleting, or an index building), so it polls. */
export function tableChanging(t: Table): boolean {
  return (
    t.status !== "ACTIVE" || t.indexes.some((i) => i.status !== undefined && i.status !== "ACTIVE")
  )
}

/** A table's key or index's key as one line: "pk (S), sk (S)". */
export function keyLabel(keys: KeySchema): string {
  const one = (k: KeyAttribute) => `${k.name} (${k.type})`
  return keys.sort ? `${one(keys.partition)}, ${one(keys.sort)}` : one(keys.partition)
}

/** A billing mode as the AWS console names it. */
export function billingLabel(mode: string): string {
  return mode === "PAY_PER_REQUEST" ? "On demand" : "Provisioned"
}

/** A table's time to live: the attribute holding each item's expiry, while it's on. */
export type TimeToLive = { status: string; attribute?: string }

export function timeToLive(d: Jsonified<DynamoDB.TimeToLiveDescription> | undefined): TimeToLive {
  const status = d?.TimeToLiveStatus ?? "DISABLED"
  const on = status === "ENABLED" || status === "ENABLING"
  return { status, ...(on && d?.AttributeName && { attribute: d.AttributeName }) }
}

/** Tags as the console's pairs, by key. */
export function tagPairs(tags: Jsonified<DynamoDB.Tag>[]): Pair[] {
  return tags
    .map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
    .sort((a, b) => a.key.localeCompare(b.key))
}

/** What saving tags does: the keys to untag, then the tags to set. */
export function tagChanges(saved: Pair[], next: Pair[]) {
  const nextKeys = new Set(next.map((p) => p.key.trim()))
  const removed = saved.map((p) => p.key).filter((key) => !nextKeys.has(key))
  const set = next
    .filter((p) => !saved.some((s) => s.key === p.key.trim() && s.value === p.value))
    .map((p) => ({ Key: p.key.trim(), Value: p.value }))
  return { removed, set }
}
