// Kinesis Data Streams: its calls through the engine, with the AWS SDK's own types.

import type { Pair } from "@/components/pairs"
import { sdkCall } from "../client"
import type { Jsonified, Kinesis, Lambda } from "../sdk"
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
function kinesisCall<Input, Output>(instance: string, operation: string, input: Jsonified<Input>) {
  return sdkCall<Input, Output>(instance, "kinesis", operation, input)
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
  async listStreams(instance: string): Promise<Stream[]> {
    const streams: Stream[] = []
    let nextToken: string | undefined
    do {
      const out = await kinesisCall<Kinesis.ListStreamsInput, Kinesis.ListStreamsOutput>(
        instance,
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

  async describeStream(instance: string, name: string): Promise<Stream> {
    const out = await kinesisCall<
      Kinesis.DescribeStreamSummaryInput,
      Kinesis.DescribeStreamSummaryOutput
    >(instance, "DescribeStreamSummary", { StreamName: name })
    return stream(out.StreamDescriptionSummary ?? {})
  },

  async createStream(
    instance: string,
    name: string,
    onDemand: boolean,
    shards: number,
  ): Promise<void> {
    await kinesisCall<Kinesis.CreateStreamInput, object>(instance, "CreateStream", {
      StreamName: name,
      StreamModeDetails: { StreamMode: onDemand ? "ON_DEMAND" : "PROVISIONED" },
      ...(!onDemand && { ShardCount: shards }),
    })
  },

  /** Deletes a stream, and its enhanced fan-out consumers with it. */
  async deleteStream(instance: string, name: string): Promise<void> {
    await kinesisCall<Kinesis.DeleteStreamInput, object>(instance, "DeleteStream", {
      StreamName: name,
      EnforceConsumerDeletion: true,
    })
  },

  /** Every shard, open and closed, all pages. */
  async listShards(instance: string, name: string): Promise<Shard[]> {
    const shards: Shard[] = []
    let nextToken: string | undefined
    do {
      const out = await kinesisCall<Kinesis.ListShardsInput, Kinesis.ListShardsOutput>(
        instance,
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
    instance: string,
    name: string,
    records: { data: string; partitionKey: string }[],
  ): Promise<{ failed: number; shards: string[] }> {
    const out = await kinesisCall<Kinesis.PutRecordsInput, Kinesis.PutRecordsOutput>(
      instance,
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
    instance: string,
    name: string,
    shardId: string,
    position: StartingPosition,
    timestamp?: string,
  ): Promise<string> {
    const out = await kinesisCall<Kinesis.GetShardIteratorInput, Kinesis.GetShardIteratorOutput>(
      instance,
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
  async getRecords(instance: string, shardId: string, iterator: string): Promise<ShardRead> {
    const out = await kinesisCall<Kinesis.GetRecordsInput, Kinesis.GetRecordsOutput>(
      instance,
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

  async updateShardCount(instance: string, name: string, target: number): Promise<void> {
    await kinesisCall<Kinesis.UpdateShardCountInput, Kinesis.UpdateShardCountOutput>(
      instance,
      "UpdateShardCount",
      { StreamName: name, TargetShardCount: target, ScalingType: "UNIFORM_SCALING" },
    )
  },

  /** Sets the retention: up when it grows, down when it shrinks. */
  async setRetention(instance: string, name: string, from: number, hours: number): Promise<void> {
    const operation =
      hours > from ? "IncreaseStreamRetentionPeriod" : "DecreaseStreamRetentionPeriod"
    await kinesisCall<Kinesis.IncreaseStreamRetentionPeriodInput, object>(instance, operation, {
      StreamName: name,
      RetentionPeriodHours: hours,
    })
  },

  /** Turns server-side encryption with the AWS managed key on or off. */
  async setEncryption(instance: string, name: string, on: boolean): Promise<void> {
    await kinesisCall<Kinesis.StartStreamEncryptionInput, object>(
      instance,
      on ? "StartStreamEncryption" : "StopStreamEncryption",
      { StreamName: name, EncryptionType: "KMS", KeyId: "alias/aws/kinesis" },
    )
  },

  async setMode(instance: string, arn: string, onDemand: boolean): Promise<void> {
    await kinesisCall<Kinesis.UpdateStreamModeInput, object>(instance, "UpdateStreamMode", {
      StreamARN: arn,
      StreamModeDetails: { StreamMode: onDemand ? "ON_DEMAND" : "PROVISIONED" },
    })
  },

  /** Every enhanced fan-out consumer, all pages. */
  async consumers(instance: string, arn: string): Promise<Consumer[]> {
    const consumers: Consumer[] = []
    let nextToken: string | undefined
    do {
      const out = await kinesisCall<
        Kinesis.ListStreamConsumersInput,
        Kinesis.ListStreamConsumersOutput
      >(instance, "ListStreamConsumers", {
        StreamARN: arn,
        ...(nextToken ? { NextToken: nextToken } : {}),
      })
      consumers.push(...(out.Consumers ?? []).map(consumer))
      nextToken = out.NextToken
    } while (nextToken)
    return consumers
  },

  /** The Lambda functions reading the stream: event source mappings on its ARN, all pages. */
  async triggers(instance: string, arn: string): Promise<StreamTrigger[]> {
    const triggers: StreamTrigger[] = []
    let marker: string | undefined
    do {
      const out = await sdkCall<
        Lambda.ListEventSourceMappingsRequest,
        Lambda.ListEventSourceMappingsResponse
      >(instance, "lambda", "ListEventSourceMappings", {
        EventSourceArn: arn,
        ...(marker ? { Marker: marker } : {}),
      })
      triggers.push(...(out.EventSourceMappings ?? []).map(streamTrigger))
      marker = out.NextMarker ?? undefined
    } while (marker)
    return triggers
  },

  async tags(instance: string, name: string): Promise<Pair[]> {
    const out = await kinesisCall<Kinesis.ListTagsForStreamInput, Kinesis.ListTagsForStreamOutput>(
      instance,
      "ListTagsForStream",
      { StreamName: name },
    )
    return (out.Tags ?? [])
      .map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key))
  },

  /** Removes what's gone, then adds what's new or changed. */
  async saveTags(instance: string, name: string, saved: Pair[], next: Pair[]): Promise<void> {
    const nextKeys = new Set(next.map((p) => p.key.trim()))
    const removed = saved.map((p) => p.key).filter((key) => !nextKeys.has(key))
    const set = next.filter(
      (p) => !saved.some((s) => s.key === p.key.trim() && s.value === p.value),
    )
    if (removed.length > 0) {
      await kinesisCall<Kinesis.RemoveTagsFromStreamInput, object>(
        instance,
        "RemoveTagsFromStream",
        {
          StreamName: name,
          TagKeys: removed,
        },
      )
    }
    if (set.length > 0) {
      await kinesisCall<Kinesis.AddTagsToStreamInput, object>(instance, "AddTagsToStream", {
        StreamName: name,
        Tags: Object.fromEntries(set.map((p) => [p.key.trim(), p.value])),
      })
    }
  },
}
