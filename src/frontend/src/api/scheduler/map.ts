// EventBridge Scheduler: outputs, as they cross in a call, in the shapes its
// console works with. Plain functions, no React, so `just test-frontend` tests them
// under plain Node.

import type { Jsonified, Scheduler } from "../sdk"
import type { ScheduleForm } from "./client"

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

/**
 * The input UpdateSchedule takes to save the form: it replaces the whole
 * schedule, so what the form doesn't edit (its window, start and end, key,
 * retries, dead-letter queue) goes back as it was. A new target keeps the
 * retry policy and dead-letter queue, not the old target's own parameters.
 */
export function scheduleUpdate(
  s: Jsonified<Scheduler.GetScheduleOutput>,
  f: ScheduleForm,
): Jsonified<Scheduler.UpdateScheduleInput> {
  const { Description: _description, ...kept } = stateUpdate(s, f.enabled ? "ENABLED" : "DISABLED")
  const current = s.Target
  const sameTarget = current?.Arn === f.targetArn
  const target = sameTarget
    ? { ...current, Arn: f.targetArn, RoleArn: f.roleArn }
    : {
        Arn: f.targetArn,
        RoleArn: f.roleArn,
        ...(current?.RetryPolicy && { RetryPolicy: current.RetryPolicy }),
        ...(current?.DeadLetterConfig && { DeadLetterConfig: current.DeadLetterConfig }),
      }
  const { Input: _input, ...withoutInput } = target
  return {
    ...kept,
    ScheduleExpression: f.expression.trim(),
    ScheduleExpressionTimezone: f.timeZone,
    ActionAfterCompletion: f.deleteAfterCompletion ? "DELETE" : "NONE",
    ...(f.description && { Description: f.description }),
    Target: f.input ? { ...withoutInput, Input: f.input } : withoutInput,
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
