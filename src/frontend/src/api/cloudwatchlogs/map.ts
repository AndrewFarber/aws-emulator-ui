// CloudWatch Logs: its outputs, as they cross in a call, in the shapes its
// console works with. Plain functions, no React, so `just test-web` tests them
// under plain Node.

import type { CloudWatchLogs, Jsonified } from "../sdk"
import type { FoundLogEventPage, LogEvent, LogEventPage, LogGroup, LogStream } from "./client"

/** One event; FilterLogEvents' events have these members too. */
export function toLogEvent(e: Jsonified<CloudWatchLogs.OutputLogEvent>): LogEvent {
  return { timestamp: e.timestamp ?? 0, ingested: e.ingestionTime ?? 0, message: e.message ?? "" }
}

/** One log group, as DescribeLogGroups lists it. */
export function toLogGroup(g: Jsonified<CloudWatchLogs.LogGroup>): LogGroup {
  return {
    name: g.logGroupName ?? "",
    // Arn ends in ":*"; LogGroupArn is the group's own ARN.
    arn: g.logGroupArn ?? g.arn ?? "",
    retentionDays: g.retentionInDays ?? undefined,
    storedBytes: g.storedBytes ?? 0,
    created: g.creationTime ?? 0,
    deletionProtection: g.deletionProtectionEnabled ?? false,
  }
}

/** One log stream, as DescribeLogStreams lists it. */
export function toLogStream(s: Jsonified<CloudWatchLogs.LogStream>): LogStream {
  return {
    name: s.logStreamName ?? "",
    created: s.creationTime ?? 0,
    lastEvent: s.lastEventTimestamp ?? undefined,
  }
}

/** One page of a stream's events, from GetLogEvents' output. */
export function toLogEventPage(
  output: Jsonified<CloudWatchLogs.GetLogEventsResponse>,
): LogEventPage {
  return {
    events: (output.events ?? []).map(toLogEvent),
    backwardToken: output.nextBackwardToken ?? "",
    forwardToken: output.nextForwardToken ?? "",
  }
}

/** One page of a search's results, from FilterLogEvents' output. */
export function toFoundLogEventPage(
  output: Jsonified<CloudWatchLogs.FilterLogEventsResponse>,
): FoundLogEventPage {
  return {
    events: (output.events ?? []).map((e) => ({
      ...toLogEvent(e),
      id: e.eventId ?? "",
      stream: e.logStreamName ?? "",
    })),
    nextToken: output.nextToken ?? undefined,
  }
}
