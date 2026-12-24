// CloudWatch: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { sqsKeys } from "../sqs/queries"
import {
  type AlarmState,
  cloudWatch,
  type MetricDataQuery,
  type NewAlarm,
  type NewDatapoint,
} from "./client"

const cloudWatchKeys = {
  all: (where: RegionParams) => ["cloudwatch", where] as const,
  alarms: (where: RegionParams) => ["cloudwatch", where, "alarms"] as const,
  alarm: (where: RegionParams, name: string) => ["cloudwatch", where, "alarm", name] as const,
  history: (where: RegionParams, name: string) =>
    ["cloudwatch", where, "alarm", name, "history"] as const,
  metrics: (where: RegionParams, namespace: string) =>
    ["cloudwatch", where, "metrics", namespace] as const,
  data: (where: RegionParams, query: Omit<MetricDataQuery, "start" | "end">, rangeMs: number) =>
    ["cloudwatch", where, "data", query, rangeMs] as const,
}

/** Every alarm, polled every few seconds while the window is visible, since states change. */
export function useAlarms(where: RegionParams) {
  return useQuery({
    queryKey: cloudWatchKeys.alarms(where),
    queryFn: () => cloudWatch.listAlarms(where),
    refetchInterval: 5_000,
  })
}

/** One alarm, by name, polled like the list. */
export function useAlarm(where: RegionParams, name: string) {
  return useQuery({
    queryKey: cloudWatchKeys.alarm(where, name),
    queryFn: () => cloudWatch.getAlarm(where, name),
    refetchInterval: 5_000,
  })
}

/** An alarm's history, newest first, polled like the alarm. */
export function useAlarmHistory(where: RegionParams, name: string) {
  return useQuery({
    queryKey: cloudWatchKeys.history(where, name),
    queryFn: () => cloudWatch.alarmHistory(where, name),
    refetchInterval: 5_000,
  })
}

/** The metrics in a namespace ("" for all); the last list stays shown while the next loads. */
export function useMetrics(where: RegionParams, namespace: string) {
  return useQuery({
    queryKey: cloudWatchKeys.metrics(where, namespace),
    queryFn: () => cloudWatch.listMetrics(where, namespace),
    placeholderData: (previous) => previous,
    refetchInterval: 10_000,
  })
}

/**
 * A metric's datapoints over the last rangeMs milliseconds. The range ends at
 * each fetch, so the polled chart moves with the clock; the result holds the
 * range it covers (milliseconds). Nothing is read while query is undefined.
 */
export function useMetricData(
  where: RegionParams,
  query: Omit<MetricDataQuery, "start" | "end"> | undefined,
  rangeMs: number,
) {
  return useQuery({
    queryKey: query
      ? cloudWatchKeys.data(where, query, rangeMs)
      : ["cloudwatch", where, "data", "none"],
    queryFn: async () => {
      const end = Date.now()
      const start = end - rangeMs
      if (!query) {
        return { start, end, points: [] } // never runs: the query is disabled without one
      }
      const points = await cloudWatch.getMetricData(where, { ...query, start, end })
      return { start, end, points }
    },
    enabled: query !== undefined,
    placeholderData: (previous) => previous,
    refetchInterval: 15_000,
  })
}

export function useCreateAlarm(where: RegionParams) {
  return useChange(
    (alarm: NewAlarm) => cloudWatch.putMetricAlarm(where, alarm),
    cloudWatchKeys.all(where),
  )
}

/**
 * Deletes an alarm. Only the list is refetched: the deleted alarm's own page
 * closes, and refetching its queries would only fail.
 */
export function useDeleteAlarm(where: RegionParams) {
  return useChange(
    (name: string) => cloudWatch.deleteAlarm(where, name),
    cloudWatchKeys.alarms(where),
  )
}

/**
 * Sets an alarm's state. Its actions can notify SNS topics and so reach
 * subscribed queues, so their queries are refreshed too.
 */
export function useSetAlarmState(where: RegionParams, name: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ state, reason }: { state: AlarmState; reason: string }) =>
      cloudWatch.setAlarmState(where, name, state, reason),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: cloudWatchKeys.all(where) })
      await qc.invalidateQueries({ queryKey: sqsKeys.all(where) })
    },
  })
}

export function useSetAlarmActionsEnabled(where: RegionParams, name: string) {
  return useChange(
    (enabled: boolean) => cloudWatch.setActionsEnabled(where, name, enabled),
    cloudWatchKeys.all(where),
  )
}

export function usePutMetricData(where: RegionParams) {
  return useChange(
    (datapoint: NewDatapoint) => cloudWatch.putMetricData(where, datapoint),
    cloudWatchKeys.all(where),
  )
}
