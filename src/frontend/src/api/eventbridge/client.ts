// EventBridge: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { TargetSettings } from "@/features/eventbridge/events"
import { type PolicyDocument, sdkCall } from "../client"
import type { EventBridge, SNS, SQS } from "../sdk"
import { toArchive, toEventBus, toPutEventsResult, toRule, toRuleTarget } from "./map"

export { targetId } from "./map"

/** An event bus: every account has "default"; others are custom. */
export type EventBus = { name: string; arn: string; description: string }

/** The bus every account has, which can't be deleted. */
export const defaultEventBus = "default"

/** A rule on a bus: it matches events by a pattern, or fires on a schedule (default bus only). */
export type Rule = {
  name: string
  arn: string
  description: string
  enabled: boolean
  eventPattern?: string
  scheduleExpression?: string
}

/** One of a rule's targets (EventBridge's term): where matching events go, and how. */
export type RuleTarget = { id: string; arn: string; settings?: TargetSettings }

/** An archive of a bus's events, and how many it holds. */
export type Archive = {
  name: string
  state: string
  eventCount: number
  retentionDays?: number
  pattern?: string
}

/** A replay of an archive: its state while it runs, and when it ended. */
export type Replay = { name: string; state: string; reason?: string; endedAt?: string }

/** One event's outcome in PutEvents: its ID, or why it wasn't accepted. */
export type PutEventsEntry = { eventId?: string; errorCode?: string; errorMessage?: string }

export const eventBridge = {
  listEventBuses: async (instance: string): Promise<EventBus[]> => {
    const buses: EventBus[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        EventBridge.ListEventBusesRequest,
        EventBridge.ListEventBusesResponse
      >(instance, "eventbridge", "ListEventBuses", { ...(token ? { NextToken: token } : {}) })
      for (const b of output.EventBuses ?? []) {
        buses.push(toEventBus(b))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return buses.sort((a, b) => a.name.localeCompare(b.name))
  },

  createEventBus: (instance: string, bus: { name: string; description: string }) =>
    sdkCall<EventBridge.CreateEventBusRequest, EventBridge.CreateEventBusResponse>(
      instance,
      "eventbridge",
      "CreateEventBus",
      {
        Name: bus.name,
        ...(bus.description ? { Description: bus.description } : {}),
      },
    ),

  /** Deletes a custom bus. The AWS Emulator refuses while the bus still has rules. */
  deleteEventBus: (instance: string, name: string) =>
    sdkCall<EventBridge.DeleteEventBusRequest, object>(instance, "eventbridge", "DeleteEventBus", {
      Name: name,
    }),

  listRules: async (instance: string, bus: string): Promise<Rule[]> => {
    const rules: Rule[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<EventBridge.ListRulesRequest, EventBridge.ListRulesResponse>(
        instance,
        "eventbridge",
        "ListRules",
        {
          EventBusName: bus,
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const r of output.Rules ?? []) {
        rules.push(toRule(r))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return rules.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates an enabled rule with an event pattern or, on the default bus only, a schedule. */
  putRule: (
    instance: string,
    bus: string,
    rule: {
      name: string
      description: string
      eventPattern?: string
      scheduleExpression?: string
      /** Kept as it is when a rule's pattern is edited; a new rule is enabled. */
      enabled?: boolean
    },
  ) =>
    sdkCall<EventBridge.PutRuleRequest, EventBridge.PutRuleResponse>(
      instance,
      "eventbridge",
      "PutRule",
      {
        Name: rule.name,
        EventBusName: bus,
        State: rule.enabled === false ? "DISABLED" : "ENABLED",
        ...(rule.description ? { Description: rule.description } : {}),
        ...(rule.eventPattern ? { EventPattern: rule.eventPattern } : {}),
        ...(rule.scheduleExpression ? { ScheduleExpression: rule.scheduleExpression } : {}),
      },
    ),

  enableRule: (instance: string, bus: string, name: string) =>
    sdkCall<EventBridge.EnableRuleRequest, object>(instance, "eventbridge", "EnableRule", {
      Name: name,
      EventBusName: bus,
    }),

  disableRule: (instance: string, bus: string, name: string) =>
    sdkCall<EventBridge.DisableRuleRequest, object>(instance, "eventbridge", "DisableRule", {
      Name: name,
      EventBusName: bus,
    }),

  /** Whether an event (the whole envelope, as JSON) matches a pattern, as EventBridge decides. */
  testEventPattern: async (instance: string, pattern: string, event: string): Promise<boolean> => {
    const output = await sdkCall<
      EventBridge.TestEventPatternRequest,
      EventBridge.TestEventPatternResponse
    >(instance, "eventbridge", "TestEventPattern", { EventPattern: pattern, Event: event })
    return output.Result ?? false
  },

  /** Changes a bus's description. */
  updateBusDescription: (instance: string, bus: string, description: string) =>
    sdkCall<EventBridge.UpdateEventBusRequest, EventBridge.UpdateEventBusResponse>(
      instance,
      "eventbridge",
      "UpdateEventBus",
      { Name: bus, Description: description },
    ),

  /** The archives of a bus's events. */
  listArchives: async (instance: string, busArn: string): Promise<Archive[]> => {
    const output = await sdkCall<EventBridge.ListArchivesRequest, EventBridge.ListArchivesResponse>(
      instance,
      "eventbridge",
      "ListArchives",
      { EventSourceArn: busArn },
    )
    return (output.Archives ?? []).map(toArchive)
  },

  /** Archives a bus's events, those a pattern matches or every one. */
  createArchive: (
    instance: string,
    busArn: string,
    archive: { name: string; pattern?: string; retentionDays?: number },
  ) =>
    sdkCall<EventBridge.CreateArchiveRequest, EventBridge.CreateArchiveResponse>(
      instance,
      "eventbridge",
      "CreateArchive",
      {
        ArchiveName: archive.name,
        EventSourceArn: busArn,
        ...(archive.pattern ? { EventPattern: archive.pattern } : {}),
        ...(archive.retentionDays ? { RetentionDays: archive.retentionDays } : {}),
      },
    ),

  deleteArchive: (instance: string, name: string) =>
    sdkCall<EventBridge.DeleteArchiveRequest, object>(instance, "eventbridge", "DeleteArchive", {
      ArchiveName: name,
    }),

  /** Sends an archive's events from a time window to the bus again. */
  startReplay: (
    instance: string,
    replay: { name: string; archiveArn: string; busArn: string; start: Date; end: Date },
  ) =>
    sdkCall<EventBridge.StartReplayRequest, EventBridge.StartReplayResponse>(
      instance,
      "eventbridge",
      "StartReplay",
      {
        ReplayName: replay.name,
        EventSourceArn: replay.archiveArn,
        EventStartTime: replay.start.toISOString(),
        EventEndTime: replay.end.toISOString(),
        Destination: { Arn: replay.busArn },
      },
    ),

  describeReplay: async (instance: string, name: string): Promise<Replay> => {
    const output = await sdkCall<
      EventBridge.DescribeReplayRequest,
      EventBridge.DescribeReplayResponse
    >(instance, "eventbridge", "DescribeReplay", { ReplayName: name })
    return {
      name: output.ReplayName ?? name,
      state: output.State ?? "",
      reason: output.StateReason ?? undefined,
      endedAt: output.ReplayEndTime ?? undefined,
    }
  },

  /** Deletes a rule; EventBridge refuses while it still has targets. */
  deleteRule: (instance: string, bus: string, name: string) =>
    sdkCall<EventBridge.DeleteRuleRequest, object>(instance, "eventbridge", "DeleteRule", {
      Name: name,
      EventBusName: bus,
    }),

  listTargets: async (instance: string, bus: string, rule: string): Promise<RuleTarget[]> => {
    const targets: RuleTarget[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        EventBridge.ListTargetsByRuleRequest,
        EventBridge.ListTargetsByRuleResponse
      >(instance, "eventbridge", "ListTargetsByRule", {
        Rule: rule,
        EventBusName: bus,
        ...(token ? { NextToken: token } : {}),
      })
      for (const t of output.Targets ?? []) targets.push(toRuleTarget(t))
      token = output.NextToken ?? undefined
    } while (token)
    return targets
  },

  /**
   * Adds one target to a rule. A target with the same ID is replaced.
   * PutTargets reports a refused target in its output, not as an error, so
   * this throws it.
   */
  putTarget: async (instance: string, bus: string, rule: string, target: RuleTarget) => {
    const output = await sdkCall<EventBridge.PutTargetsRequest, EventBridge.PutTargetsResponse>(
      instance,
      "eventbridge",
      "PutTargets",
      {
        Rule: rule,
        EventBusName: bus,
        Targets: [{ Id: target.id, Arn: target.arn }],
      },
    )
    const failed = output.FailedEntries?.[0]
    if (failed) {
      throw new Error(failed.ErrorMessage ?? failed.ErrorCode ?? "The target was refused")
    }
  },

  /** Removes targets by ID; like PutTargets, it reports a refused one in its output. */
  removeTargets: async (instance: string, bus: string, rule: string, ids: string[]) => {
    const output = await sdkCall<
      EventBridge.RemoveTargetsRequest,
      EventBridge.RemoveTargetsResponse
    >(instance, "eventbridge", "RemoveTargets", {
      Rule: rule,
      EventBusName: bus,
      Ids: ids,
    })
    const failed = output.FailedEntries?.[0]
    if (failed) {
      throw new Error(failed.ErrorMessage ?? failed.ErrorCode ?? "A target wasn't removed")
    }
  },

  /**
   * Adds a statement to a queue's policy that lets a rule send to it, as the
   * AWS console does when it adds a queue target. Without it EventBridge drops
   * the rule's events for the queue. The statement's Sid names the rule, so it
   * is added only once; the policy's other statements are kept.
   */
  allowRuleToSendToQueue: async (
    instance: string,
    ruleArn: string,
    queue: { url: string; arn: string },
  ) => {
    const output = await sdkCall<SQS.GetQueueAttributesRequest, SQS.GetQueueAttributesResult>(
      instance,
      "sqs",
      "GetQueueAttributes",
      { QueueUrl: queue.url, AttributeNames: ["Policy"] },
    )
    const current = output.Attributes?.Policy
    const policy: PolicyDocument = current ? JSON.parse(current) : { Version: "2012-10-17" }
    const statements = [policy.Statement ?? []].flat()
    const sid = `rule-target-${ruleArn}`
    if (statements.some((s) => s.Sid === sid)) {
      return
    }
    statements.push({
      Sid: sid,
      Effect: "Allow",
      Principal: { Service: "events.amazonaws.com" },
      Action: "sqs:SendMessage",
      Resource: queue.arn,
      Condition: { ArnEquals: { "aws:SourceArn": ruleArn } },
    })
    await sdkCall<SQS.SetQueueAttributesRequest, object>(instance, "sqs", "SetQueueAttributes", {
      QueueUrl: queue.url,
      Attributes: { Policy: JSON.stringify({ ...policy, Statement: statements }) },
    })
  },

  /**
   * Adds a statement to a topic's policy that lets a rule publish to it, as
   * the AWS console does when it adds a topic target. Without it EventBridge
   * drops the rule's events for the topic. Added once per rule, like the
   * queue's statement.
   */
  allowRuleToPublishToTopic: async (instance: string, ruleArn: string, topicArn: string) => {
    const output = await sdkCall<SNS.GetTopicAttributesInput, SNS.GetTopicAttributesResponse>(
      instance,
      "sns",
      "GetTopicAttributes",
      { TopicArn: topicArn },
    )
    const current = output.Attributes?.Policy
    const policy: PolicyDocument = current ? JSON.parse(current) : { Version: "2012-10-17" }
    const statements = [policy.Statement ?? []].flat()
    const sid = `rule-target-${ruleArn}`
    if (statements.some((s) => s.Sid === sid)) {
      return
    }
    statements.push({
      Sid: sid,
      Effect: "Allow",
      Principal: { Service: "events.amazonaws.com" },
      Action: "sns:Publish",
      Resource: topicArn,
      Condition: { ArnEquals: { "aws:SourceArn": ruleArn } },
    })
    await sdkCall<SNS.SetTopicAttributesInput, object>(instance, "sns", "SetTopicAttributes", {
      TopicArn: topicArn,
      AttributeName: "Policy",
      AttributeValue: JSON.stringify({ ...policy, Statement: statements }),
    })
  },

  /**
   * Puts one event on a bus. EventBridge reports a refused event in the
   * output (FailedEntryCount and the entry's error), not as an error.
   */
  putEvent: async (
    instance: string,
    bus: string,
    event: { source: string; detailType: string; detail: string },
  ): Promise<{ failedCount: number; entries: PutEventsEntry[] }> => {
    const output = await sdkCall<EventBridge.PutEventsRequest, EventBridge.PutEventsResponse>(
      instance,
      "eventbridge",
      "PutEvents",
      {
        Entries: [
          {
            EventBusName: bus,
            Source: event.source,
            DetailType: event.detailType,
            Detail: event.detail,
          },
        ],
      },
    )
    return toPutEventsResult(output)
  },
}
