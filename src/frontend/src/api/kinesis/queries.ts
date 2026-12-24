// Kinesis Data Streams: TanStack Query hooks for its console, and their query
// keys. Reading records is in reader.ts: it keeps an iterator per shard.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { useChange } from "../queries"
import { kinesis } from "./client"
import { streamChanging } from "./map"

const kinesisKeys = {
  streams: (where: RegionParams) => ["kinesis", where, "streams"] as const,
  stream: (where: RegionParams, name: string) => ["kinesis", where, "stream", name] as const,
  shards: (where: RegionParams, name: string) => ["kinesis", where, "shards", name] as const,
  consumers: (where: RegionParams, arn: string) => ["kinesis", where, "consumers", arn] as const,
  triggers: (where: RegionParams, arn: string) => ["kinesis", where, "triggers", arn] as const,
  tags: (where: RegionParams, name: string) => ["kinesis", where, "tags", name] as const,
}

/** How often a changing stream (creating, resharding) is read again. */
const changingPollMs = 1_000

export function useStreams(where: RegionParams) {
  return useQuery({
    queryKey: kinesisKeys.streams(where),
    queryFn: () => kinesis.listStreams(where),
    refetchInterval: (q) => (q.state.data?.some(streamChanging) ? changingPollMs : false),
  })
}

/** A stream's summary, read again every second while it's changing. */
export function useStream(where: RegionParams, name: string) {
  return useQuery({
    queryKey: kinesisKeys.stream(where, name),
    queryFn: () => kinesis.describeStream(where, name),
    refetchInterval: (q) => (q.state.data && streamChanging(q.state.data) ? changingPollMs : false),
  })
}

export function useShards(where: RegionParams, name: string) {
  return useQuery({
    queryKey: kinesisKeys.shards(where, name),
    queryFn: () => kinesis.listShards(where, name),
  })
}

/** What a change to a stream makes stale: its summary, its shards and the list. */
function useStreamChanged(where: RegionParams, name: string) {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: kinesisKeys.stream(where, name) }),
      qc.invalidateQueries({ queryKey: kinesisKeys.shards(where, name) }),
      qc.invalidateQueries({ queryKey: kinesisKeys.streams(where) }),
    ])
}

export function useCreateStream(where: RegionParams) {
  return useChange(
    ({ name, onDemand, shards }: { name: string; onDemand: boolean; shards: number }) =>
      kinesis.createStream(where, name, onDemand, shards),
    kinesisKeys.streams(where),
  )
}

export function useDeleteStream(where: RegionParams) {
  return useChange((name: string) => kinesis.deleteStream(where, name), kinesisKeys.streams(where))
}

export function usePutRecords(where: RegionParams, name: string) {
  return useMutation({
    mutationFn: (records: { data: string; partitionKey: string }[]) =>
      kinesis.putRecords(where, name, records),
  })
}

export function useUpdateShardCount(where: RegionParams, name: string) {
  const changed = useStreamChanged(where, name)
  return useMutation({
    mutationFn: (target: number) => kinesis.updateShardCount(where, name, target),
    onSettled: changed,
  })
}

export function useSetRetention(where: RegionParams, name: string) {
  const changed = useStreamChanged(where, name)
  return useMutation({
    mutationFn: ({ from, hours }: { from: number; hours: number }) =>
      kinesis.setRetention(where, name, from, hours),
    onSettled: changed,
  })
}

export function useSetEncryption(where: RegionParams, name: string) {
  const changed = useStreamChanged(where, name)
  return useMutation({
    mutationFn: (on: boolean) => kinesis.setEncryption(where, name, on),
    onSettled: changed,
  })
}

export function useSetMode(where: RegionParams, name: string, arn: string) {
  const changed = useStreamChanged(where, name)
  return useMutation({
    mutationFn: (onDemand: boolean) => kinesis.setMode(where, arn, onDemand),
    onSettled: changed,
  })
}

export function useConsumers(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: kinesisKeys.consumers(where, arn),
    queryFn: () => kinesis.consumers(where, arn),
  })
}

export function useTriggers(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: kinesisKeys.triggers(where, arn),
    queryFn: () => kinesis.triggers(where, arn),
  })
}

export function useStreamTags(where: RegionParams, name: string) {
  return useQuery({
    queryKey: kinesisKeys.tags(where, name),
    queryFn: () => kinesis.tags(where, name),
  })
}

export function useSaveStreamTags(where: RegionParams, name: string) {
  return useChange(
    ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
      kinesis.saveTags(where, name, saved, next),
    kinesisKeys.tags(where, name),
  )
}
