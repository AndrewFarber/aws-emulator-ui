// CloudWatch Logs: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { sdkCall } from "../client"
import type { CloudWatchLogs, Jsonified } from "../sdk"
import { toFoundLogEventPage, toLogEventPage, toLogGroup, toLogStream } from "./map"

/** The retention periods CloudWatch Logs accepts, in days. */
export const retentionDays = [
  1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288,
  3653,
] as const

/** A log group. Times are milliseconds since the epoch, as CloudWatch Logs gives them. */
export type LogGroup = {
  name: string
  arn: string
  /** Days its events are kept; undefined means they never expire. */
  retentionDays?: number
  storedBytes: number
  created: number
  /** Whether DeleteLogGroup is refused until it's turned off. */
  deletionProtection: boolean
}

export type LogStream = {
  name: string
  /** When its newest event happened; undefined while it has none. */
  lastEvent?: number
}

/** One event of a log stream. */
export type LogEvent = { timestamp: number; message: string }

/** One page of a stream's events, oldest first, with the tokens to read on either side. */
export type LogEventPage = {
  events: LogEvent[]
  /** Reads the events before this page. */
  backwardToken: string
  /** Reads the events after this page, including ones not written yet. */
  forwardToken: string
}

/** One event found by a search across a group's streams. */
export type FoundLogEvent = LogEvent & { id: string; stream: string }

/** One page of a search's results. */
export type FoundLogEventPage = { events: FoundLogEvent[]; nextToken?: string }

// CloudWatch Logs' outputs, as the SDK types them and calls carry them.
type DescribeLogGroupsOutput = Jsonified<CloudWatchLogs.DescribeLogGroupsResponse>
type DescribeLogStreamsOutput = Jsonified<CloudWatchLogs.DescribeLogStreamsResponse>

export const logs = {
  /**
   * Every log group whose name begins with prefix ("" for all), or with
   * contains, whose name holds it anywhere (case-insensitive); sorted by name.
   */
  listLogGroups: async (
    where: RegionParams,
    prefix: string,
    contains = false,
  ): Promise<LogGroup[]> => {
    const groups: LogGroup[] = []
    let token: string | undefined
    do {
      const output: DescribeLogGroupsOutput = await sdkCall<
        CloudWatchLogs.DescribeLogGroupsRequest,
        CloudWatchLogs.DescribeLogGroupsResponse
      >(where, "cloudwatchlogs", "DescribeLogGroups", {
        ...(prefix
          ? contains
            ? { logGroupNamePattern: prefix }
            : { logGroupNamePrefix: prefix }
          : {}),
        ...(token ? { nextToken: token } : {}),
      })
      for (const g of output.logGroups ?? []) {
        groups.push(toLogGroup(g))
      }
      token = output.nextToken ?? undefined
    } while (token)
    return groups.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One log group, by name. DescribeLogGroups finds it by prefix, so pick the exact name. */
  getLogGroup: async (where: RegionParams, name: string): Promise<LogGroup> => {
    const groups = await logs.listLogGroups(where, name)
    const group = groups.find((g) => g.name === name)
    if (!group) {
      throw new Error(`Log group ${name} doesn't exist`)
    }
    return group
  },

  /** Creates a log group, then sets its retention when one is given. */
  createLogGroup: async (where: RegionParams, name: string, retention?: number) => {
    await sdkCall<CloudWatchLogs.CreateLogGroupRequest, object>(
      where,
      "cloudwatchlogs",
      "CreateLogGroup",
      { logGroupName: name },
    )
    if (retention) {
      await logs.setRetention(where, name, retention)
    }
  },

  deleteLogGroup: (where: RegionParams, name: string) =>
    sdkCall<CloudWatchLogs.DeleteLogGroupRequest, object>(
      where,
      "cloudwatchlogs",
      "DeleteLogGroup",
      { logGroupName: name },
    ),

  /** Keeps a group's events for days; undefined keeps them forever. */
  setRetention: (where: RegionParams, group: string, days: number | undefined) =>
    days
      ? sdkCall<CloudWatchLogs.PutRetentionPolicyRequest, object>(
          where,
          "cloudwatchlogs",
          "PutRetentionPolicy",
          {
            logGroupName: group,
            retentionInDays: days,
          },
        )
      : sdkCall<CloudWatchLogs.DeleteRetentionPolicyRequest, object>(
          where,
          "cloudwatchlogs",
          "DeleteRetentionPolicy",
          { logGroupName: group },
        ),

  /** Every stream of a group, the one with the newest event first. */
  listLogStreams: async (where: RegionParams, group: string): Promise<LogStream[]> => {
    const streams: LogStream[] = []
    let token: string | undefined
    do {
      const output: DescribeLogStreamsOutput = await sdkCall<
        CloudWatchLogs.DescribeLogStreamsRequest,
        CloudWatchLogs.DescribeLogStreamsResponse
      >(where, "cloudwatchlogs", "DescribeLogStreams", {
        logGroupName: group,
        orderBy: "LastEventTime",
        descending: true,
        ...(token ? { nextToken: token } : {}),
      })
      for (const s of output.logStreams ?? []) {
        streams.push(toLogStream(s))
      }
      token = output.nextToken ?? undefined
    } while (token)
    return streams
  },

  deleteLogStream: (where: RegionParams, group: string, stream: string) =>
    sdkCall<CloudWatchLogs.DeleteLogStreamRequest, object>(
      where,
      "cloudwatchlogs",
      "DeleteLogStream",
      {
        logGroupName: group,
        logStreamName: stream,
      },
    ),

  /**
   * One page of a stream's events. With no token, the newest page; with a
   * token from an earlier page, the events before or after it.
   */
  getLogEvents: async (
    where: RegionParams,
    group: string,
    stream: string,
    token?: string,
  ): Promise<LogEventPage> => {
    const output = await sdkCall<
      CloudWatchLogs.GetLogEventsRequest,
      CloudWatchLogs.GetLogEventsResponse
    >(where, "cloudwatchlogs", "GetLogEvents", {
      logGroupName: group,
      logStreamName: stream,
      startFromHead: false,
      limit: 100,
      ...(token ? { nextToken: token } : {}),
    })
    return toLogEventPage(output)
  },

  /**
   * One page of the events across a group's streams that match pattern ("" for
   * all), from startTime on (undefined for all time).
   */
  filterLogEvents: async (
    where: RegionParams,
    group: string,
    search: { pattern: string; startTime?: number },
    token?: string,
  ): Promise<FoundLogEventPage> => {
    const output = await sdkCall<
      CloudWatchLogs.FilterLogEventsRequest,
      CloudWatchLogs.FilterLogEventsResponse
    >(where, "cloudwatchlogs", "FilterLogEvents", {
      logGroupName: group,
      limit: 100,
      ...(search.pattern ? { filterPattern: search.pattern } : {}),
      ...(search.startTime ? { startTime: search.startTime } : {}),
      ...(token ? { nextToken: token } : {}),
    })
    return toFoundLogEventPage(output)
  },

  /** Starts a Logs Insights query over groups and a time range (ms); resolves to its ID. */
  startQuery: async (
    where: RegionParams,
    groups: string[],
    range: { start: number; end: number },
    query: string,
  ): Promise<string> => {
    const output = await sdkCall<
      CloudWatchLogs.StartQueryRequest,
      CloudWatchLogs.StartQueryResponse
    >(where, "cloudwatchlogs", "StartQuery", {
      logGroupNames: groups,
      // Insights takes seconds.
      startTime: Math.floor(range.start / 1000),
      endTime: Math.ceil(range.end / 1000),
      queryString: query,
    })
    return output.queryId ?? ""
  },

  /** A query's status and rows so far. */
  queryResults: async (
    where: RegionParams,
    queryId: string,
  ): Promise<{
    status: string
    results: { field?: string; value?: string }[][]
    matched?: number
  }> => {
    const output = await sdkCall<
      CloudWatchLogs.GetQueryResultsRequest,
      CloudWatchLogs.GetQueryResultsResponse
    >(where, "cloudwatchlogs", "GetQueryResults", { queryId })
    return {
      status: output.status ?? "",
      results: output.results ?? [],
      matched: output.statistics?.recordsMatched,
    }
  },

  /** The fields a group's events have, with how often each appears. */
  groupFields: async (
    where: RegionParams,
    group: string,
  ): Promise<{ name: string; percent: number }[]> => {
    const output = await sdkCall<
      CloudWatchLogs.GetLogGroupFieldsRequest,
      CloudWatchLogs.GetLogGroupFieldsResponse
    >(where, "cloudwatchlogs", "GetLogGroupFields", { logGroupName: group })
    return (output.logGroupFields ?? []).map((f) => ({
      name: f.name ?? "",
      percent: f.percent ?? 0,
    }))
  },

  /** One event's every field, from a query row's @ptr. */
  logRecord: async (where: RegionParams, pointer: string): Promise<Record<string, string>> => {
    const output = await sdkCall<
      CloudWatchLogs.GetLogRecordRequest,
      CloudWatchLogs.GetLogRecordResponse
    >(where, "cloudwatchlogs", "GetLogRecord", { logRecordPointer: pointer })
    return output.logRecord ?? {}
  },

  /** A group's tags, by its ARN (without the ":*" some ARNs end in). */
  tags: async (where: RegionParams, arn: string): Promise<Pair[]> => {
    const output = await sdkCall<
      CloudWatchLogs.ListTagsForResourceRequest,
      CloudWatchLogs.ListTagsForResourceResponse
    >(where, "cloudwatchlogs", "ListTagsForResource", { resourceArn: arn.replace(/:\*$/, "") })
    return Object.entries(output.tags ?? {}).map(([key, value]) => ({ key, value }))
  },

  /** Replaces a group's tags: removes the keys that went, then sets the rest. */
  saveTags: async (where: RegionParams, arn: string, saved: Pair[], next: Pair[]) => {
    const resourceArn = arn.replace(/:\*$/, "")
    const kept = new Set(next.map((t) => t.key.trim()))
    const removed = saved.map((t) => t.key).filter((k) => !kept.has(k))
    if (removed.length > 0) {
      await sdkCall<CloudWatchLogs.UntagResourceRequest, object>(
        where,
        "cloudwatchlogs",
        "UntagResource",
        {
          resourceArn,
          tagKeys: removed,
        },
      )
    }
    if (next.length > 0) {
      await sdkCall<CloudWatchLogs.TagResourceRequest, object>(
        where,
        "cloudwatchlogs",
        "TagResource",
        {
          resourceArn,
          tags: Object.fromEntries(next.map((t) => [t.key.trim(), t.value])),
        },
      )
    }
  },

  /** Turns deletion protection on or off: while on, DeleteLogGroup is refused. */
  setDeletionProtection: (where: RegionParams, group: string, enabled: boolean) =>
    sdkCall<CloudWatchLogs.PutLogGroupDeletionProtectionRequest, object>(
      where,
      "cloudwatchlogs",
      "PutLogGroupDeletionProtection",
      { logGroupIdentifier: group, deletionProtectionEnabled: enabled },
    ),

  /** A group's metric filters: their patterns and the metrics they feed. */
  metricFilters: async (
    where: RegionParams,
    group: string,
  ): Promise<{ name: string; pattern: string; metrics: string[] }[]> => {
    const output = await sdkCall<
      CloudWatchLogs.DescribeMetricFiltersRequest,
      CloudWatchLogs.DescribeMetricFiltersResponse
    >(where, "cloudwatchlogs", "DescribeMetricFilters", { logGroupName: group })
    return (output.metricFilters ?? []).map((f) => ({
      name: f.filterName ?? "",
      pattern: f.filterPattern ?? "",
      metrics: (f.metricTransformations ?? []).map(
        (t) => `${t.metricNamespace ?? ""}/${t.metricName ?? ""}`,
      ),
    }))
  },

  /** Which sample lines a filter pattern matches, with the values it extracts. */
  testPattern: async (
    where: RegionParams,
    pattern: string,
    lines: string[],
  ): Promise<{ line: number; message: string; extracted: Record<string, string> }[]> => {
    const output = await sdkCall<
      CloudWatchLogs.TestMetricFilterRequest,
      CloudWatchLogs.TestMetricFilterResponse
    >(where, "cloudwatchlogs", "TestMetricFilter", {
      filterPattern: pattern,
      logEventMessages: lines,
    })
    return (output.matches ?? []).map((m) => ({
      line: m.eventNumber ?? 0,
      message: m.eventMessage ?? "",
      extracted: m.extractedValues ?? {},
    }))
  },

  /** Writes one event, timestamped now, creating the stream first when it's new. */
  writeLogEvent: async (
    where: RegionParams,
    group: string,
    event: { stream: string; newStream: boolean; message: string },
  ) => {
    if (event.newStream) {
      await sdkCall<CloudWatchLogs.CreateLogStreamRequest, object>(
        where,
        "cloudwatchlogs",
        "CreateLogStream",
        {
          logGroupName: group,
          logStreamName: event.stream,
        },
      )
    }
    await sdkCall<CloudWatchLogs.PutLogEventsRequest, CloudWatchLogs.PutLogEventsResponse>(
      where,
      "cloudwatchlogs",
      "PutLogEvents",
      {
        logGroupName: group,
        logStreamName: event.stream,
        logEvents: [{ timestamp: Date.now(), message: event.message }],
      },
    )
  },
}
