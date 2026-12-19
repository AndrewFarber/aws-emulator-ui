// EventBridge: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { EventBridge, Jsonified } from "../sdk"
import type { Archive, EventBus, PutEventsEntry, Rule, RuleTarget } from "./client"

/**
 * A target ID from the resource's name, the last part of its ARN. IDs allow
 * only letters, numbers, dots, hyphens and underscores, up to 64 characters.
 */
export function targetId(arn: string): string {
  const name = arn.slice(Math.max(arn.lastIndexOf(":"), arn.lastIndexOf("/")) + 1)
  const safe = name.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 64)
  return safe || "target"
}

/** One bus, as ListEventBuses lists it. */
export function toEventBus(b: Jsonified<EventBridge.EventBus>): EventBus {
  return { name: b.Name ?? "", arn: b.Arn ?? "", description: b.Description ?? "" }
}

/** One rule, as ListRules lists it. */
export function toRule(r: Jsonified<EventBridge.Rule>): Rule {
  return {
    name: r.Name ?? "",
    arn: r.Arn ?? "",
    description: r.Description ?? "",
    enabled: r.State === "ENABLED",
    eventPattern: r.EventPattern ?? undefined,
    scheduleExpression: r.ScheduleExpression ?? undefined,
  }
}

/** One of a rule's targets, as ListTargetsByRule lists it. */
export function toRuleTarget(t: Jsonified<EventBridge.Target>): RuleTarget {
  return {
    id: t.Id ?? "",
    arn: t.Arn ?? "",
    settings: {
      input: t.Input ?? undefined,
      inputPath: t.InputPath ?? undefined,
      inputTransformer: t.InputTransformer
        ? {
            paths: t.InputTransformer.InputPathsMap ?? undefined,
            template: t.InputTransformer.InputTemplate ?? "",
          }
        : undefined,
      maxAttempts: t.RetryPolicy?.MaximumRetryAttempts ?? undefined,
      maxAgeSeconds: t.RetryPolicy?.MaximumEventAgeInSeconds ?? undefined,
      deadLetterArn: t.DeadLetterConfig?.Arn ?? undefined,
      messageGroupId: t.SqsParameters?.MessageGroupId ?? undefined,
    },
  }
}

/** One archive, as ListArchives lists it. */
export function toArchive(a: Jsonified<EventBridge.Archive>): Archive {
  return {
    name: a.ArchiveName ?? "",
    state: a.State ?? "",
    eventCount: a.EventCount ?? 0,
    retentionDays: a.RetentionDays ?? undefined,
  }
}

/** PutEvents' outcome: how many events it refused, and each event's ID or error. */
export function toPutEventsResult(output: Jsonified<EventBridge.PutEventsResponse>): {
  failedCount: number
  entries: PutEventsEntry[]
} {
  return {
    failedCount: output.FailedEntryCount ?? 0,
    entries: (output.Entries ?? []).map((e) => ({
      eventId: e.EventId ?? undefined,
      errorCode: e.ErrorCode ?? undefined,
      errorMessage: e.ErrorMessage ?? undefined,
    })),
  }
}
