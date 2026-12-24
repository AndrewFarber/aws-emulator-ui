// DynamoDB: its calls through the engine, with the AWS SDK's own types.

import type { RegionParams } from "@/api/types"
import type { Pair } from "../../components/pairs"
import { sdkCall } from "../client"
import type { DynamoDB, Jsonified } from "../sdk"
import type { Item } from "./attribute-values"
import { type Table, type TimeToLive, table, tagChanges, tagPairs, timeToLive } from "./map"
import type { KeyAttribute, SearchInput, SearchPage } from "./search"

/** How many items a page of the explorer reads, as the AWS console does. */
export const pageSize = 50

/** BatchWriteItem's limit: requests per call. */
const batchLimit = 25

/** What a new table takes here: its name and key, and whether it has a stream. */
export type NewTable = {
  name: string
  partition: KeyAttribute
  sort?: KeyAttribute
  /** A stream of new and old images, as Lambda's triggers read. */
  stream: boolean
}

/** One DynamoDB call, its input and output typed by the SDK. */
function ddb<Input, Output>(where: RegionParams, operation: string, input: Jsonified<Input>) {
  return sdkCall<Input, Output>(where, "dynamodb", operation, input)
}

export const dynamodb = {
  /** Every table's name, all pages. */
  async listTables(where: RegionParams): Promise<string[]> {
    const names: string[] = []
    let start: string | undefined
    do {
      const out = await ddb<DynamoDB.ListTablesInput, DynamoDB.ListTablesOutput>(
        where,
        "ListTables",
        start === undefined ? {} : { ExclusiveStartTableName: start },
      )
      names.push(...(out.TableNames ?? []))
      start = out.LastEvaluatedTableName
    } while (start !== undefined)
    return names
  },

  async describeTable(where: RegionParams, name: string): Promise<Table> {
    const out = await ddb<DynamoDB.DescribeTableInput, DynamoDB.DescribeTableOutput>(
      where,
      "DescribeTable",
      { TableName: name },
    )
    return table(out.Table ?? {})
  },

  async createTable(where: RegionParams, t: NewTable): Promise<void> {
    const keys = t.sort ? [t.partition, t.sort] : [t.partition]
    await ddb<DynamoDB.CreateTableInput, DynamoDB.CreateTableOutput>(where, "CreateTable", {
      TableName: t.name,
      AttributeDefinitions: keys.map((k) => ({ AttributeName: k.name, AttributeType: k.type })),
      KeySchema: [
        { AttributeName: t.partition.name, KeyType: "HASH" },
        ...(t.sort ? [{ AttributeName: t.sort.name, KeyType: "RANGE" as const }] : []),
      ],
      BillingMode: "PAY_PER_REQUEST",
      ...(t.stream && {
        StreamSpecification: { StreamEnabled: true, StreamViewType: "NEW_AND_OLD_IMAGES" },
      }),
    })
  },

  async deleteTable(where: RegionParams, name: string): Promise<void> {
    await ddb<DynamoDB.DeleteTableInput, DynamoDB.DeleteTableOutput>(where, "DeleteTable", {
      TableName: name,
    })
  },

  /** One page of a query or a scan. */
  async search(
    where: RegionParams,
    tableName: string,
    mode: "scan" | "query",
    input: SearchInput,
    start: Item | undefined,
  ): Promise<SearchPage> {
    const common = {
      TableName: tableName,
      Limit: pageSize,
      ...(start && { ExclusiveStartKey: start }),
    }
    const out =
      mode === "query"
        ? await ddb<DynamoDB.QueryInput, DynamoDB.QueryOutput>(where, "Query", {
            ...common,
            ...input,
          })
        : await ddb<DynamoDB.ScanInput, DynamoDB.ScanOutput>(where, "Scan", {
            ...common,
            IndexName: input.IndexName,
            FilterExpression: input.FilterExpression,
            ExpressionAttributeNames: input.ExpressionAttributeNames,
            ExpressionAttributeValues: input.ExpressionAttributeValues,
          })
    return {
      items: (out.Items ?? []) as Item[],
      count: out.Count ?? 0,
      scanned: out.ScannedCount ?? 0,
      ...(out.LastEvaluatedKey && { lastKey: out.LastEvaluatedKey as Item }),
    }
  },

  /** How many items a table holds now, counted by a scan: its reported count lags. */
  async countItems(where: RegionParams, tableName: string): Promise<number> {
    let count = 0
    let start: Item | undefined
    do {
      const out = await ddb<DynamoDB.ScanInput, DynamoDB.ScanOutput>(where, "Scan", {
        TableName: tableName,
        Select: "COUNT",
        ...(start && { ExclusiveStartKey: start }),
      })
      count += out.Count ?? 0
      start = out.LastEvaluatedKey as Item | undefined
    } while (start)
    return count
  },

  /** One item by its key, read consistently; undefined when there is none. */
  async getItem(where: RegionParams, tableName: string, key: Item): Promise<Item | undefined> {
    const out = await ddb<DynamoDB.GetItemInput, DynamoDB.GetItemOutput>(where, "GetItem", {
      TableName: tableName,
      Key: key,
      ConsistentRead: true,
    })
    return out.Item as Item | undefined
  },

  /** Writes an item; with onlyNew, refuses to replace one with the same key. */
  async putItem(
    where: RegionParams,
    tableName: string,
    item: Item,
    onlyNew?: { partitionKey: string },
  ): Promise<void> {
    await ddb<DynamoDB.PutItemInput, DynamoDB.PutItemOutput>(where, "PutItem", {
      TableName: tableName,
      Item: item,
      ...(onlyNew && {
        ConditionExpression: "attribute_not_exists(#pk)",
        ExpressionAttributeNames: { "#pk": onlyNew.partitionKey },
      }),
    })
  },

  async deleteItem(where: RegionParams, tableName: string, key: Item): Promise<void> {
    await ddb<DynamoDB.DeleteItemInput, DynamoDB.DeleteItemOutput>(where, "DeleteItem", {
      TableName: tableName,
      Key: key,
    })
  },

  /**
   * Deletes every item a scan finds (all of them, or those a filter keeps),
   * reading only their keys, 25 deletes a call; returns how many it deleted.
   */
  async deleteMatching(
    where: RegionParams,
    tableName: string,
    keyNames: string[],
    filter?: Pick<
      SearchInput,
      "FilterExpression" | "ExpressionAttributeNames" | "ExpressionAttributeValues"
    >,
  ): Promise<number> {
    const names: Record<string, string> = { ...filter?.ExpressionAttributeNames }
    const projection = keyNames.map((name, i) => {
      names[`#key${i}`] = name
      return `#key${i}`
    })
    let deleted = 0
    let start: Item | undefined
    do {
      const out = await ddb<DynamoDB.ScanInput, DynamoDB.ScanOutput>(where, "Scan", {
        TableName: tableName,
        ProjectionExpression: projection.join(", "),
        ExpressionAttributeNames: names,
        ...(filter?.FilterExpression && { FilterExpression: filter.FilterExpression }),
        ...(filter?.ExpressionAttributeValues && {
          ExpressionAttributeValues: filter.ExpressionAttributeValues,
        }),
        ...(start && { ExclusiveStartKey: start }),
      })
      const keys = (out.Items ?? []) as Item[]
      for (let i = 0; i < keys.length; i += batchLimit) {
        await deleteKeys(where, tableName, keys.slice(i, i + batchLimit))
      }
      deleted += keys.length
      start = out.LastEvaluatedKey as Item | undefined
    } while (start)
    return deleted
  },

  async timeToLive(where: RegionParams, tableName: string): Promise<TimeToLive> {
    const out = await ddb<DynamoDB.DescribeTimeToLiveInput, DynamoDB.DescribeTimeToLiveOutput>(
      where,
      "DescribeTimeToLive",
      { TableName: tableName },
    )
    return timeToLive(out.TimeToLiveDescription)
  },

  async updateTimeToLive(
    where: RegionParams,
    tableName: string,
    attribute: string,
    enabled: boolean,
  ): Promise<void> {
    await ddb<DynamoDB.UpdateTimeToLiveInput, DynamoDB.UpdateTimeToLiveOutput>(
      where,
      "UpdateTimeToLive",
      {
        TableName: tableName,
        TimeToLiveSpecification: { AttributeName: attribute, Enabled: enabled },
      },
    )
  },

  /** Whether point-in-time recovery is on. */
  async pointInTimeRecovery(where: RegionParams, tableName: string): Promise<boolean> {
    const out = await ddb<
      DynamoDB.DescribeContinuousBackupsInput,
      DynamoDB.DescribeContinuousBackupsOutput
    >(where, "DescribeContinuousBackups", { TableName: tableName })
    const status =
      out.ContinuousBackupsDescription?.PointInTimeRecoveryDescription?.PointInTimeRecoveryStatus
    return status === "ENABLED"
  },

  async updatePointInTimeRecovery(
    where: RegionParams,
    tableName: string,
    enabled: boolean,
  ): Promise<void> {
    await ddb<DynamoDB.UpdateContinuousBackupsInput, DynamoDB.UpdateContinuousBackupsOutput>(
      where,
      "UpdateContinuousBackups",
      {
        TableName: tableName,
        PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: enabled },
      },
    )
  },

  async updateDeletionProtection(
    where: RegionParams,
    tableName: string,
    enabled: boolean,
  ): Promise<void> {
    await ddb<DynamoDB.UpdateTableInput, DynamoDB.UpdateTableOutput>(where, "UpdateTable", {
      TableName: tableName,
      DeletionProtectionEnabled: enabled,
    })
  },

  /** Turns the table's stream on (new and old images) or off. */
  async updateStream(where: RegionParams, tableName: string, enabled: boolean): Promise<void> {
    await ddb<DynamoDB.UpdateTableInput, DynamoDB.UpdateTableOutput>(where, "UpdateTable", {
      TableName: tableName,
      StreamSpecification: enabled
        ? { StreamEnabled: true, StreamViewType: "NEW_AND_OLD_IMAGES" }
        : { StreamEnabled: false },
    })
  },

  async tags(where: RegionParams, arn: string): Promise<Pair[]> {
    const out = await ddb<DynamoDB.ListTagsOfResourceInput, DynamoDB.ListTagsOfResourceOutput>(
      where,
      "ListTagsOfResource",
      { ResourceArn: arn },
    )
    return tagPairs(out.Tags ?? [])
  },

  /** Untags what's gone, then tags what's new or changed. */
  async saveTags(where: RegionParams, arn: string, saved: Pair[], next: Pair[]): Promise<void> {
    const { removed, set } = tagChanges(saved, next)
    if (removed.length > 0) {
      await ddb<DynamoDB.UntagResourceInput, object>(where, "UntagResource", {
        ResourceArn: arn,
        TagKeys: removed,
      })
    }
    if (set.length > 0) {
      await ddb<DynamoDB.TagResourceInput, object>(where, "TagResource", {
        ResourceArn: arn,
        Tags: set,
      })
    }
  },

  /** Runs one PartiQL statement; a SELECT gives a page of items and maybe a next token. */
  async executeStatement(
    where: RegionParams,
    statement: string,
    nextToken: string | undefined,
  ): Promise<{ items: Item[]; nextToken?: string }> {
    const out = await ddb<DynamoDB.ExecuteStatementInput, DynamoDB.ExecuteStatementOutput>(
      where,
      "ExecuteStatement",
      { Statement: statement, ...(nextToken && { NextToken: nextToken }) },
    )
    return {
      items: (out.Items ?? []) as Item[],
      ...(out.NextToken && { nextToken: out.NextToken }),
    }
  },
}

/** Deletes up to 25 items by key, sending again what DynamoDB leaves unprocessed. */
async function deleteKeys(where: RegionParams, tableName: string, keys: Item[]): Promise<void> {
  let requests: Jsonified<DynamoDB.WriteRequest>[] | undefined = keys.map((key) => ({
    DeleteRequest: { Key: key },
  }))
  for (let attempt = 0; requests && requests.length > 0 && attempt < 5; attempt++) {
    const out: Jsonified<DynamoDB.BatchWriteItemOutput> = await ddb<
      DynamoDB.BatchWriteItemInput,
      DynamoDB.BatchWriteItemOutput
    >(where, "BatchWriteItem", { RequestItems: { [tableName]: requests } })
    requests = out.UnprocessedItems?.[tableName]
  }
  if (requests && requests.length > 0) {
    throw new Error(`${requests.length} deletes stayed unprocessed after 5 tries.`)
  }
}
