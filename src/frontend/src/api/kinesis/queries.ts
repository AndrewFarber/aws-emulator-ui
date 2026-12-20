// Kinesis Data Streams: TanStack Query hooks for its console, and their query
// keys. Reading records is in reader.ts: it keeps an iterator per shard.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Pair } from "../../components/pairs"
import { kinesis } from "./client"
import { streamChanging } from "./map"

const kinesisKeys = {
  all: (instance: string) => ["kinesis", instance] as const,
  streams: (instance: string) => ["kinesis", instance, "streams"] as const,
  stream: (instance: string, name: string) => ["kinesis", instance, "stream", name] as const,
  shards: (instance: string, name: string) => ["kinesis", instance, "shards", name] as const,
  consumers: (instance: string, arn: string) => ["kinesis", instance, "consumers", arn] as const,
  triggers: (instance: string, arn: string) => ["kinesis", instance, "triggers", arn] as const,
  tags: (instance: string, name: string) => ["kinesis", instance, "tags", name] as const,
}

/** How often a changing stream (creating, resharding) is read again. */
const changingPollMs = 1_000

export function useStreams(instance: string) {
  return useQuery({
    queryKey: kinesisKeys.streams(instance),
    queryFn: () => kinesis.listStreams(instance),
    refetchInterval: (q) => (q.state.data?.some(streamChanging) ? changingPollMs : false),
  })
}

/** A stream's summary, read again every second while it's changing. */
export function useStream(instance: string, name: string) {
  return useQuery({
    queryKey: kinesisKeys.stream(instance, name),
    queryFn: () => kinesis.describeStream(instance, name),
    refetchInterval: (q) => (q.state.data && streamChanging(q.state.data) ? changingPollMs : false),
  })
}

export function useShards(instance: string, name: string) {
  return useQuery({
    queryKey: kinesisKeys.shards(instance, name),
    queryFn: () => kinesis.listShards(instance, name),
  })
}

/** What a change to a stream makes stale: its summary, its shards and the list. */
function useStreamChanged(instance: string, name: string) {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: kinesisKeys.stream(instance, name) }),
      qc.invalidateQueries({ queryKey: kinesisKeys.shards(instance, name) }),
      qc.invalidateQueries({ queryKey: kinesisKeys.streams(instance) }),
    ])
}

export function useCreateStream(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ name, onDemand, shards }: { name: string; onDemand: boolean; shards: number }) =>
      kinesis.createStream(instance, name, onDemand, shards),
    onSettled: () => qc.invalidateQueries({ queryKey: kinesisKeys.streams(instance) }),
  })
}

export function useDeleteStream(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => kinesis.deleteStream(instance, name),
    onSettled: () => qc.invalidateQueries({ queryKey: kinesisKeys.streams(instance) }),
  })
}

export function usePutRecords(instance: string, name: string) {
  return useMutation({
    mutationFn: (records: { data: string; partitionKey: string }[]) =>
      kinesis.putRecords(instance, name, records),
  })
}

export function useUpdateShardCount(instance: string, name: string) {
  const changed = useStreamChanged(instance, name)
  return useMutation({
    mutationFn: (target: number) => kinesis.updateShardCount(instance, name, target),
    onSettled: changed,
  })
}

export function useSetRetention(instance: string, name: string) {
  const changed = useStreamChanged(instance, name)
  return useMutation({
    mutationFn: ({ from, hours }: { from: number; hours: number }) =>
      kinesis.setRetention(instance, name, from, hours),
    onSettled: changed,
  })
}

export function useSetEncryption(instance: string, name: string) {
  const changed = useStreamChanged(instance, name)
  return useMutation({
    mutationFn: (on: boolean) => kinesis.setEncryption(instance, name, on),
    onSettled: changed,
  })
}

export function useSetMode(instance: string, name: string, arn: string) {
  const changed = useStreamChanged(instance, name)
  return useMutation({
    mutationFn: (onDemand: boolean) => kinesis.setMode(instance, arn, onDemand),
    onSettled: changed,
  })
}

export function useConsumers(instance: string, arn: string) {
  return useQuery({
    queryKey: kinesisKeys.consumers(instance, arn),
    queryFn: () => kinesis.consumers(instance, arn),
  })
}

export function useTriggers(instance: string, arn: string) {
  return useQuery({
    queryKey: kinesisKeys.triggers(instance, arn),
    queryFn: () => kinesis.triggers(instance, arn),
  })
}

export function useStreamTags(instance: string, name: string) {
  return useQuery({
    queryKey: kinesisKeys.tags(instance, name),
    queryFn: () => kinesis.tags(instance, name),
  })
}

export function useSaveStreamTags(instance: string, name: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
      kinesis.saveTags(instance, name, saved, next),
    onSettled: () => qc.invalidateQueries({ queryKey: kinesisKeys.tags(instance, name) }),
  })
}
