// EventBridge Scheduler: outputs, as they cross in a call, in the shapes its
// console works with. Plain functions, no React, so `just test-web` tests them
// under plain Node.

import type { Jsonified, Scheduler } from "../sdk"

/** A schedule as GetSchedule describes it; times as ISO 8601. */
export type Schedule = {
  name: string
  group: string
  arn: string
  /** ENABLED or DISABLED. */
  state: string
  expression: string
  timeZone: string
  description?: string
  start?: string
  end?: string
  /** OFF, or FLEXIBLE with up to so many minutes. */
  windowMinutes?: number
  /** NONE or DELETE. */
  afterCompletion: string
  created?: string
  modified?: string
  target: {
    arn: string
    roleArn: string
    input?: string
    deadLetterArn?: string
    maxAgeSeconds?: number
    retries?: number
    /** A FIFO queue target's message group, an event bus target's source and detail type. */
    sqsGroupId?: string
    eventSource?: string
    eventDetailType?: string
  }
}

export function schedule(s: Jsonified<Scheduler.GetScheduleOutput>): Schedule {
  const t = s.Target
  const flexible = s.FlexibleTimeWindow?.Mode === "FLEXIBLE"
  return {
    name: s.Name ?? "",
    group: s.GroupName ?? "default",
    arn: s.Arn ?? "",
    state: s.State ?? "ENABLED",
    expression: s.ScheduleExpression ?? "",
    timeZone: s.ScheduleExpressionTimezone ?? "UTC",
    ...(s.Description && { description: s.Description }),
    ...(s.StartDate !== undefined && { start: s.StartDate }),
    ...(s.EndDate !== undefined && { end: s.EndDate }),
    ...(flexible && { windowMinutes: s.FlexibleTimeWindow?.MaximumWindowInMinutes ?? 0 }),
    afterCompletion: s.ActionAfterCompletion ?? "NONE",
    ...(s.CreationDate !== undefined && { created: s.CreationDate }),
    ...(s.LastModificationDate !== undefined && { modified: s.LastModificationDate }),
    target: {
      arn: t?.Arn ?? "",
      roleArn: t?.RoleArn ?? "",
      ...(t?.Input !== undefined && { input: t.Input }),
      ...(t?.DeadLetterConfig?.Arn && { deadLetterArn: t.DeadLetterConfig.Arn }),
      ...(t?.RetryPolicy?.MaximumEventAgeInSeconds !== undefined && {
        maxAgeSeconds: t.RetryPolicy.MaximumEventAgeInSeconds,
      }),
      ...(t?.RetryPolicy?.MaximumRetryAttempts !== undefined && {
        retries: t.RetryPolicy.MaximumRetryAttempts,
      }),
      ...(t?.SqsParameters?.MessageGroupId && { sqsGroupId: t.SqsParameters.MessageGroupId }),
      ...(t?.EventBridgeParameters?.Source && { eventSource: t.EventBridgeParameters.Source }),
      ...(t?.EventBridgeParameters?.DetailType && {
        eventDetailType: t.EventBridgeParameters.DetailType,
      }),
    },
  }
}

/**
 * The input UpdateSchedule takes to change only the state: it replaces the
 * whole schedule, so everything else goes back as it was.
 */
export function stateUpdate(
  s: Jsonified<Scheduler.GetScheduleOutput>,
  state: "ENABLED" | "DISABLED",
): Jsonified<Scheduler.UpdateScheduleInput> {
  return {
    Name: s.Name ?? "",
    GroupName: s.GroupName,
    ScheduleExpression: s.ScheduleExpression ?? "",
    ScheduleExpressionTimezone: s.ScheduleExpressionTimezone,
    FlexibleTimeWindow: s.FlexibleTimeWindow ?? { Mode: "OFF" },
    Target: s.Target ?? { Arn: "", RoleArn: "" },
    State: state,
    ...(s.Description !== undefined && { Description: s.Description }),
    ...(s.StartDate !== undefined && { StartDate: s.StartDate }),
    ...(s.EndDate !== undefined && { EndDate: s.EndDate }),
    ...(s.KmsKeyArn !== undefined && { KmsKeyArn: s.KmsKeyArn }),
    ...(s.ActionAfterCompletion !== undefined && {
      ActionAfterCompletion: s.ActionAfterCompletion,
    }),
  }
}

/** Epoch milliseconds from an ISO time, or undefined. */
export function epoch(iso: string | undefined): number | undefined {
  return iso === undefined ? undefined : Date.parse(iso)
}

/** How long until a time, for a list: "in 42 s", "in 3 min", "in 5 h", "in 2 days". */
export function untilLabel(ms: number, now: number): string {
  const s = Math.round((ms - now) / 1000)
  if (s < 60) return `in ${Math.max(0, s)} s`
  if (s < 3600) return `in ${Math.round(s / 60)} min`
  if (s < 86_400) return `in ${Math.round(s / 3600)} h`
  return `in ${Math.round(s / 86_400)} days`
}

/** A time in a time zone, as people read it: "2026-12-24 18:00:00". */
export function wallLabel(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(ms))
}
