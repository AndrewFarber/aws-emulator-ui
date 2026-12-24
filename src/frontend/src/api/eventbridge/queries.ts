// EventBridge: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { sqs } from "../sqs/client"
import { sqsKeys } from "../sqs/queries"
import { eventBridge, type Rule, targetId } from "./client"

const eventBridgeKeys = {
  all: (where: RegionParams) => ["eventbridge", where] as const,
  buses: (where: RegionParams) => ["eventbridge", where, "buses"] as const,
  rules: (where: RegionParams, bus: string) => ["eventbridge", where, "rules", bus] as const,
  targets: (where: RegionParams, bus: string, rule: string) =>
    ["eventbridge", where, "targets", bus, rule] as const,
}

export function useEventBuses(where: RegionParams) {
  return useQuery({
    queryKey: eventBridgeKeys.buses(where),
    queryFn: () => eventBridge.listEventBuses(where),
  })
}

export function useRules(where: RegionParams, bus: string) {
  return useQuery({
    queryKey: eventBridgeKeys.rules(where, bus),
    queryFn: () => eventBridge.listRules(where, bus),
  })
}

export function useRuleTargets(where: RegionParams, bus: string, rule: string) {
  return useQuery({
    queryKey: eventBridgeKeys.targets(where, bus, rule),
    queryFn: () => eventBridge.listTargets(where, bus, rule),
  })
}

export function useCreateEventBus(where: RegionParams) {
  return useChange(
    (bus: { name: string; description: string }) => eventBridge.createEventBus(where, bus),
    eventBridgeKeys.all(where),
  )
}

export function useDeleteEventBus(where: RegionParams) {
  return useChange(
    (name: string) => eventBridge.deleteEventBus(where, name),
    eventBridgeKeys.all(where),
  )
}

export function usePutRule(where: RegionParams, bus: string) {
  return useChange(
    (rule: {
      name: string
      description: string
      eventPattern?: string
      scheduleExpression?: string
      enabled?: boolean
    }) => eventBridge.putRule(where, bus, rule),
    eventBridgeKeys.all(where),
  )
}

/** Enables or disables a rule. */
export function useSetRuleEnabled(where: RegionParams, bus: string) {
  return useChange(
    ({ name, enabled }: { name: string; enabled: boolean }) =>
      enabled
        ? eventBridge.enableRule(where, bus, name)
        : eventBridge.disableRule(where, bus, name),
    eventBridgeKeys.all(where),
  )
}

/** Deletes a rule: removes its targets first, since EventBridge refuses otherwise. */
export function useDeleteRule(where: RegionParams, bus: string) {
  return useChange(async (name: string) => {
    const targets = await eventBridge.listTargets(where, bus, name)
    if (targets.length > 0) {
      const ids = targets.map((t) => t.id)
      await eventBridge.removeTargets(where, bus, name, ids)
    }
    await eventBridge.deleteRule(where, bus, name)
  }, eventBridgeKeys.all(where))
}

/** Adds a target by its ARN: a function, a stream, or anything else EventBridge sends to. */
export function useAddTarget(where: RegionParams, bus: string, rule: string) {
  return useChange(
    (arn: string) => eventBridge.putTarget(where, bus, rule, { id: targetId(arn), arn }),
    eventBridgeKeys.all(where),
  )
}

/**
 * Adds a queue target, by the queue's URL: looks up its ARN and, if allowSend,
 * first lets the rule send to it through the queue's policy.
 */
export function useAddQueueTarget(where: RegionParams, bus: string, rule: Rule) {
  return useChange(async (queue: { url: string; allowSend: boolean }) => {
    const { arn } = await sqs.details(where, queue.url)
    if (queue.allowSend) {
      await eventBridge.allowRuleToSendToQueue(where, rule.arn, { url: queue.url, arn })
    }
    await eventBridge.putTarget(where, bus, rule.name, { id: targetId(arn), arn })
  }, eventBridgeKeys.all(where))
}

/** Adds a topic target and, if allowPublish, first lets the rule publish to it. */
export function useAddTopicTarget(where: RegionParams, bus: string, rule: Rule) {
  return useChange(async (topic: { arn: string; allowPublish: boolean }) => {
    if (topic.allowPublish) {
      await eventBridge.allowRuleToPublishToTopic(where, rule.arn, topic.arn)
    }
    await eventBridge.putTarget(where, bus, rule.name, {
      id: targetId(topic.arn),
      arn: topic.arn,
    })
  }, eventBridgeKeys.all(where))
}

export function useRemoveTarget(where: RegionParams, bus: string, rule: string) {
  return useChange(
    (id: string) => eventBridge.removeTargets(where, bus, rule, [id]),
    eventBridgeKeys.all(where),
  )
}

/** Putting an event reaches queues through rules, so it refreshes their queries too. */
export function usePutEvent(where: RegionParams, bus: string) {
  return useChange(
    (event: { source: string; detailType: string; detail: string }) =>
      eventBridge.putEvent(where, bus, event),
    sqsKeys.all(where),
  )
}

/** Whether an event matches a pattern; asks the instance, changes nothing. */
export function useTestEventPattern(where: RegionParams) {
  return useMutation({
    mutationFn: ({ pattern, event }: { pattern: string; event: string }) =>
      eventBridge.testEventPattern(where, pattern, event),
  })
}

/** Whether a rule's pattern matches an event (the whole envelope, as JSON); asks the instance. */
export function useRuleMatch(where: RegionParams, rule: Rule, event: string) {
  return useQuery({
    queryKey: [...eventBridgeKeys.all(where), "match", rule.name, event],
    queryFn: () => eventBridge.testEventPattern(where, rule.eventPattern ?? "", event),
  })
}

export function useArchives(where: RegionParams, busArn: string) {
  return useQuery({
    queryKey: [...eventBridgeKeys.all(where), "archives", busArn],
    queryFn: () => eventBridge.listArchives(where, busArn),
    // An archive's count moves as events arrive.
    refetchInterval: 10_000,
  })
}

export function useCreateArchive(where: RegionParams, busArn: string) {
  return useChange(
    (archive: { name: string; pattern?: string }) =>
      eventBridge.createArchive(where, busArn, archive),
    eventBridgeKeys.all(where),
  )
}

export function useDeleteArchive(where: RegionParams) {
  return useChange(
    (name: string) => eventBridge.deleteArchive(where, name),
    eventBridgeKeys.all(where),
  )
}

export function useStartReplay(where: RegionParams) {
  return useMutation({
    mutationFn: (replay: {
      name: string
      archiveArn: string
      busArn: string
      start: Date
      end: Date
    }) => eventBridge.startReplay(where, replay),
  })
}

/** A replay's state, polled while it's STARTING or RUNNING. */
export function useReplay(where: RegionParams, name: string | undefined) {
  return useQuery({
    queryKey: [...eventBridgeKeys.all(where), "replay", name ?? ""],
    queryFn: () => eventBridge.describeReplay(where, name ?? ""),
    enabled: name !== undefined,
    refetchInterval: (q) =>
      q.state.data && ["STARTING", "RUNNING"].includes(q.state.data.state) ? 1_000 : false,
  })
}
