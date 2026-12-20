// CloudWatch: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  type AlarmState,
  cloudWatch,
  type MetricDataQuery,
  type NewAlarm,
  type NewDatapoint,
} from "./client"

const cloudWatchKeys = {
  all: (instance: string) => ["cloudwatch", instance] as const,
  alarms: (instance: string) => ["cloudwatch", instance, "alarms"] as const,
  alarm: (instance: string, name: string) => ["cloudwatch", instance, "alarm", name] as const,
  history: (instance: string, name: string) =>
    ["cloudwatch", instance, "alarm", name, "history"] as const,
  metrics: (instance: string, namespace: string) =>
    ["cloudwatch", instance, "metrics", namespace] as const,
  data: (instance: string, query: Omit<MetricDataQuery, "start" | "end">, rangeMs: number) =>
    ["cloudwatch", instance, "data", query, rangeMs] as const,
}

/** Every alarm, polled every few seconds while the window is visible, since states change. */
export function useAlarms(instance: string) {
  return useQuery({
    queryKey: cloudWatchKeys.alarms(instance),
    queryFn: () => cloudWatch.listAlarms(instance),
    refetchInterval: 5_000,
  })
}

/** One alarm, by name, polled like the list. */
export function useAlarm(instance: string, name: string) {
  return useQuery({
    queryKey: cloudWatchKeys.alarm(instance, name),
    queryFn: () => cloudWatch.getAlarm(instance, name),
    refetchInterval: 5_000,
  })
}

/** An alarm's history, newest first, polled like the alarm. */
export function useAlarmHistory(instance: string, name: string) {
  return useQuery({
    queryKey: cloudWatchKeys.history(instance, name),
    queryFn: () => cloudWatch.alarmHistory(instance, name),
    refetchInterval: 5_000,
  })
}

/** The metrics in a namespace ("" for all); the last list stays shown while the next loads. */
export function useMetrics(instance: string, namespace: string) {
  return useQuery({
    queryKey: cloudWatchKeys.metrics(instance, namespace),
    queryFn: () => cloudWatch.listMetrics(instance, namespace),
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
  instance: string,
  query: Omit<MetricDataQuery, "start" | "end"> | undefined,
  rangeMs: number,
) {
  return useQuery({
    queryKey: query
      ? cloudWatchKeys.data(instance, query, rangeMs)
      : ["cloudwatch", instance, "data", "none"],
    queryFn: async () => {
      const end = Date.now()
      const start = end - rangeMs
      if (!query) {
        return { start, end, points: [] } // never runs: the query is disabled without one
      }
      const points = await cloudWatch.getMetricData(instance, { ...query, start, end })
      return { start, end, points }
    },
    enabled: query !== undefined,
    placeholderData: (previous) => previous,
    refetchInterval: 15_000,
  })
}

/** Any change in CloudWatch refreshes every CloudWatch query of the instance. */
function useCloudWatchMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: cloudWatchKeys.all(instance) }),
  })
}

export function useCreateAlarm(instance: string) {
  return useCloudWatchMutation(instance, (alarm: NewAlarm) =>
    cloudWatch.putMetricAlarm(instance, alarm),
  )
}

/**
 * Deletes an alarm. Only the list is refetched: the deleted alarm's own page
 * closes, and refetching its queries would only fail.
 */
export function useDeleteAlarm(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => cloudWatch.deleteAlarm(instance, name),
    onSettled: () => qc.invalidateQueries({ queryKey: cloudWatchKeys.alarms(instance) }),
  })
}

/**
 * Sets an alarm's state. Its actions can notify SNS topics and so reach
 * subscribed queues, so their queries are refreshed too.
 */
export function useSetAlarmState(instance: string, name: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ state, reason }: { state: AlarmState; reason: string }) =>
      cloudWatch.setAlarmState(instance, name, state, reason),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: cloudWatchKeys.all(instance) })
      await qc.invalidateQueries({ queryKey: ["sqs", instance] })
    },
  })
}

export function useSetAlarmActionsEnabled(instance: string, name: string) {
  return useCloudWatchMutation(instance, (enabled: boolean) =>
    cloudWatch.setActionsEnabled(instance, name, enabled),
  )
}

export function usePutMetricData(instance: string) {
  return useCloudWatchMutation(instance, (datapoint: NewDatapoint) =>
    cloudWatch.putMetricData(instance, datapoint),
  )
}
