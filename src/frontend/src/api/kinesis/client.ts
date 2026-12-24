// Kinesis Data Streams: its calls through the engine, with the AWS SDK's own types.

import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { sdkCall } from "../client"
import { lambda } from "../lambda/client"
import type { Jsonified, Kinesis } from "../sdk"
import {
  type Consumer,
  consumer,
  type Stream,
  type StreamTrigger,
  stream,
  streamTrigger,
} from "./map"
import type { Shard, StartingPosition, StreamRecord } from "./records"

/** One Kinesis call, its input and output typed by the SDK. */
function kinesisCall<Input, Output>(
  where: RegionParams,
  operation: string,
  input: Jsonified<Input>,
) {
  return sdkCall<Input, Output>(where, "kinesis", operation, input)
}

/** How many records one GetRecords asks for. */
const readLimit = 1000

/** What one read of a shard got: its records, and where the next read starts. */
export type ShardRead = {
  records: StreamRecord[]
  /** None once a closed shard has been read to its end. */
  next?: string
  /** A closed shard's children, to read on from. */
  children: string[]
}

export const kinesis = {
  async listStreams(where: RegionParams): Promise<Stream[]> {
    const streams: Stream[] = []
    let nextToken: string | undefined
    do {
      const out = await kinesisCall<Kinesis.ListStreamsInput, Kinesis.ListStreamsOutput>(
        where,
        "ListStreams",
        nextToken ? { NextToken: nextToken } : {},
      )
      for (const s of out.StreamSummaries ?? []) {
        streams.push(
          stream({
            StreamName: s.StreamName,
            StreamARN: s.StreamARN,
            StreamStatus: s.StreamStatus,
            StreamModeDetails: s.StreamModeDetails,
            StreamCreationTimestamp: s.StreamCreationTimestamp,
          }),
        )
      }
      nextToken = out.HasMoreStreams ? out.NextToken : undefined
    } while (nextToken)
    return streams.sort((a, b) => a.name.localeCompare(b.name))
  },

  async describeStream(where: RegionParams, name: string): Promise<Stream> {
    const out = await kinesisCall<
      Kinesis.DescribeStreamSummaryInput,
      Kinesis.DescribeStreamSummaryOutput
    >(where, "DescribeStreamSummary", { StreamName: name })
    return stream(out.StreamDescriptionSummary ?? {})
  },

  async createStream(
    where: RegionParams,
    name: string,
    onDemand: boolean,
    shards: number,
  ): Promise<void> {
    await kinesisCall<Kinesis.CreateStreamInput, object>(where, "CreateStream", {
      StreamName: name,
      StreamModeDetails: { StreamMode: onDemand ? "ON_DEMAND" : "PROVISIONED" },
      ...(!onDemand && { ShardCount: shards }),
    })
  },

  /** Deletes a stream, and its enhanced fan-out consumers with it. */
  async deleteStream(where: RegionParams, name: string): Promise<void> {
    await kinesisCall<Kinesis.DeleteStreamInput, object>(where, "DeleteStream", {
      StreamName: name,
      EnforceConsumerDeletion: true,
    })
  },

  /** Every shard, open and closed, all pages. */
  async listShards(where: RegionParams, name: string): Promise<Shard[]> {
    const shards: Shard[] = []
    let nextToken: string | undefined
    do {
      const out = await kinesisCall<Kinesis.ListShardsInput, Kinesis.ListShardsOutput>(
        where,
        "ListShards",
        // With a NextToken, ListShards takes no stream name.
        nextToken ? { NextToken: nextToken } : { StreamName: name },
      )
      for (const s of out.Shards ?? []) {
        shards.push({
          id: s.ShardId ?? "",
          ...(s.ParentShardId && { parent: s.ParentShardId }),
          ...(s.AdjacentParentShardId && { adjacentParent: s.AdjacentParentShardId }),
          startingHashKey: s.HashKeyRange?.StartingHashKey ?? "0",
          endingHashKey: s.HashKeyRange?.EndingHashKey ?? "0",
          ...(s.SequenceNumberRange?.EndingSequenceNumber && {
            endingSequence: s.SequenceNumberRange.EndingSequenceNumber,
          }),
        })
      }
      nextToken = out.NextToken
    } while (nextToken)
    return shards
  },

  /** Puts records; returns how many failed, and where each one went. */
  async putRecords(
    where: RegionParams,
    name: string,
    records: { data: string; partitionKey: string }[],
  ): Promise<{ failed: number; shards: string[] }> {
    const out = await kinesisCall<Kinesis.PutRecordsInput, Kinesis.PutRecordsOutput>(
      where,
      "PutRecords",
      {
        StreamName: name,
        Records: records.map((r) => ({ Data: r.data, PartitionKey: r.partitionKey })),
      },
    )
    return {
      failed: out.FailedRecordCount ?? 0,
      shards: (out.Records ?? []).map((r) => r.ShardId ?? r.ErrorCode ?? ""),
    }
  },

  /** Where a shard's read starts: its oldest record, its next one, or one at a time. */
  async shardIterator(
    where: RegionParams,
    name: string,
    shardId: string,
    position: StartingPosition,
    timestamp?: string,
  ): Promise<string> {
    const out = await kinesisCall<Kinesis.GetShardIteratorInput, Kinesis.GetShardIteratorOutput>(
      where,
      "GetShardIterator",
      {
        StreamName: name,
        ShardId: shardId,
        ShardIteratorType: position,
        ...(position === "AT_TIMESTAMP" && timestamp && { Timestamp: timestamp }),
      },
    )
    return out.ShardIterator ?? ""
  },

  /** One GetRecords from an iterator. */
  async getRecords(where: RegionParams, shardId: string, iterator: string): Promise<ShardRead> {
    const out = await kinesisCall<Kinesis.GetRecordsInput, Kinesis.GetRecordsOutput>(
      where,
      "GetRecords",
      { ShardIterator: iterator, Limit: readLimit },
    )
    return {
      records: (out.Records ?? []).map((r) => ({
        shardId,
        sequenceNumber: r.SequenceNumber ?? "",
        partitionKey: r.PartitionKey ?? "",
        ...(r.ApproximateArrivalTimestamp !== undefined && {
          arrived: r.ApproximateArrivalTimestamp,
        }),
        data: r.Data ?? "",
      })),
      ...(out.NextShardIterator && { next: out.NextShardIterator }),
      children: (out.ChildShards ?? []).map((c) => c.ShardId ?? "").filter((id) => id !== ""),
    }
  },

  async updateShardCount(where: RegionParams, name: string, target: number): Promise<void> {
    await kinesisCall<Kinesis.UpdateShardCountInput, Kinesis.UpdateShardCountOutput>(
      where,
      "UpdateShardCount",
      { StreamName: name, TargetShardCount: target, ScalingType: "UNIFORM_SCALING" },
    )
  },

  /** Sets the retention: up when it grows, down when it shrinks. */
  async setRetention(
    where: RegionParams,
    name: string,
    from: number,
    hours: number,
  ): Promise<void> {
    const operation =
      hours > from ? "IncreaseStreamRetentionPeriod" : "DecreaseStreamRetentionPeriod"
    await kinesisCall<Kinesis.IncreaseStreamRetentionPeriodInput, object>(where, operation, {
      StreamName: name,
      RetentionPeriodHours: hours,
    })
  },

  /** Turns server-side encryption with the AWS managed key on or off. */
  async setEncryption(where: RegionParams, name: string, on: boolean): Promise<void> {
    await kinesisCall<Kinesis.StartStreamEncryptionInput, object>(
      where,
      on ? "StartStreamEncryption" : "StopStreamEncryption",
      { StreamName: name, EncryptionType: "KMS", KeyId: "alias/aws/kinesis" },
    )
  },

  async setMode(where: RegionParams, arn: string, onDemand: boolean): Promise<void> {
    await kinesisCall<Kinesis.UpdateStreamModeInput, object>(where, "UpdateStreamMode", {
      StreamARN: arn,
      StreamModeDetails: { StreamMode: onDemand ? "ON_DEMAND" : "PROVISIONED" },
    })
  },

  /** Every enhanced fan-out consumer, all pages. */
  async consumers(where: RegionParams, arn: string): Promise<Consumer[]> {
    const consumers: Consumer[] = []
    let nextToken: string | undefined
    do {
      const out = await kinesisCall<
        Kinesis.ListStreamConsumersInput,
        Kinesis.ListStreamConsumersOutput
      >(where, "ListStreamConsumers", {
        StreamARN: arn,
        ...(nextToken ? { NextToken: nextToken } : {}),
      })
      consumers.push(...(out.Consumers ?? []).map(consumer))
      nextToken = out.NextToken
    } while (nextToken)
    return consumers
  },

  /** The Lambda functions reading the stream: event source mappings on its ARN, all pages. */
  async triggers(where: RegionParams, arn: string): Promise<StreamTrigger[]> {
    return (await lambda.mappings(where, { EventSourceArn: arn })).map(streamTrigger)
  },

  async tags(where: RegionParams, name: string): Promise<Pair[]> {
    const out = await kinesisCall<Kinesis.ListTagsForStreamInput, Kinesis.ListTagsForStreamOutput>(
      where,
      "ListTagsForStream",
      { StreamName: name },
    )
    return (out.Tags ?? [])
      .map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key))
  },

  /** Removes what's gone, then adds what's new or changed. */
  async saveTags(where: RegionParams, name: string, saved: Pair[], next: Pair[]): Promise<void> {
    const nextKeys = new Set(next.map((p) => p.key.trim()))
    const removed = saved.map((p) => p.key).filter((key) => !nextKeys.has(key))
    const set = next.filter(
      (p) => !saved.some((s) => s.key === p.key.trim() && s.value === p.value),
    )
    if (removed.length > 0) {
      await kinesisCall<Kinesis.RemoveTagsFromStreamInput, object>(where, "RemoveTagsFromStream", {
        StreamName: name,
        TagKeys: removed,
      })
    }
    if (set.length > 0) {
      await kinesisCall<Kinesis.AddTagsToStreamInput, object>(where, "AddTagsToStream", {
        StreamName: name,
        Tags: Object.fromEntries(set.map((p) => [p.key.trim(), p.value])),
      })
    }
  },
}
