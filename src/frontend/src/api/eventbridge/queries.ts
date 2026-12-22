// EventBridge: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
import { useChange } from "../queries"
import { sqs } from "../sqs/client"
import { sqsKeys } from "../sqs/queries"
import { eventBridge, type Rule, targetId } from "./client"

const eventBridgeKeys = {
  all: (instance: string) => ["eventbridge", instance] as const,
  buses: (instance: string) => ["eventbridge", instance, "buses"] as const,
  rules: (instance: string, bus: string) => ["eventbridge", instance, "rules", bus] as const,
  targets: (instance: string, bus: string, rule: string) =>
    ["eventbridge", instance, "targets", bus, rule] as const,
}

export function useEventBuses(instance: string) {
  return useQuery({
    queryKey: eventBridgeKeys.buses(instance),
    queryFn: () => eventBridge.listEventBuses(instance),
  })
}

export function useRules(instance: string, bus: string) {
  return useQuery({
    queryKey: eventBridgeKeys.rules(instance, bus),
    queryFn: () => eventBridge.listRules(instance, bus),
  })
}

export function useRuleTargets(instance: string, bus: string, rule: string) {
  return useQuery({
    queryKey: eventBridgeKeys.targets(instance, bus, rule),
    queryFn: () => eventBridge.listTargets(instance, bus, rule),
  })
}

export function useCreateEventBus(instance: string) {
  return useChange(
    (bus: { name: string; description: string }) => eventBridge.createEventBus(instance, bus),
    eventBridgeKeys.all(instance),
  )
}

export function useDeleteEventBus(instance: string) {
  return useChange(
    (name: string) => eventBridge.deleteEventBus(instance, name),
    eventBridgeKeys.all(instance),
  )
}

export function usePutRule(instance: string, bus: string) {
  return useChange(
    (rule: {
      name: string
      description: string
      eventPattern?: string
      scheduleExpression?: string
      enabled?: boolean
    }) => eventBridge.putRule(instance, bus, rule),
    eventBridgeKeys.all(instance),
  )
}

/** Enables or disables a rule. */
export function useSetRuleEnabled(instance: string, bus: string) {
  return useChange(
    ({ name, enabled }: { name: string; enabled: boolean }) =>
      enabled
        ? eventBridge.enableRule(instance, bus, name)
        : eventBridge.disableRule(instance, bus, name),
    eventBridgeKeys.all(instance),
  )
}

/** Deletes a rule: removes its targets first, since EventBridge refuses otherwise. */
export function useDeleteRule(instance: string, bus: string) {
  return useChange(async (name: string) => {
    const targets = await eventBridge.listTargets(instance, bus, name)
    if (targets.length > 0) {
      const ids = targets.map((t) => t.id)
      await eventBridge.removeTargets(instance, bus, name, ids)
    }
    await eventBridge.deleteRule(instance, bus, name)
  }, eventBridgeKeys.all(instance))
}

/** Adds a target by its ARN: a function, a stream, or anything else EventBridge sends to. */
export function useAddTarget(instance: string, bus: string, rule: string) {
  return useChange(
    (arn: string) => eventBridge.putTarget(instance, bus, rule, { id: targetId(arn), arn }),
    eventBridgeKeys.all(instance),
  )
}

/**
 * Adds a queue target, by the queue's URL: looks up its ARN and, if allowSend,
 * first lets the rule send to it through the queue's policy.
 */
export function useAddQueueTarget(instance: string, bus: string, rule: Rule) {
  return useChange(async (queue: { url: string; allowSend: boolean }) => {
    const { arn } = await sqs.details(instance, queue.url)
    if (queue.allowSend) {
      await eventBridge.allowRuleToSendToQueue(instance, rule.arn, { url: queue.url, arn })
    }
    await eventBridge.putTarget(instance, bus, rule.name, { id: targetId(arn), arn })
  }, eventBridgeKeys.all(instance))
}

/** Adds a topic target and, if allowPublish, first lets the rule publish to it. */
export function useAddTopicTarget(instance: string, bus: string, rule: Rule) {
  return useChange(async (topic: { arn: string; allowPublish: boolean }) => {
    if (topic.allowPublish) {
      await eventBridge.allowRuleToPublishToTopic(instance, rule.arn, topic.arn)
    }
    await eventBridge.putTarget(instance, bus, rule.name, {
      id: targetId(topic.arn),
      arn: topic.arn,
    })
  }, eventBridgeKeys.all(instance))
}

export function useRemoveTarget(instance: string, bus: string, rule: string) {
  return useChange(
    (id: string) => eventBridge.removeTargets(instance, bus, rule, [id]),
    eventBridgeKeys.all(instance),
  )
}

/** Putting an event reaches queues through rules, so it refreshes their queries too. */
export function usePutEvent(instance: string, bus: string) {
  return useChange(
    (event: { source: string; detailType: string; detail: string }) =>
      eventBridge.putEvent(instance, bus, event),
    sqsKeys.all(instance),
  )
}

/** Whether an event matches a pattern; asks the instance, changes nothing. */
export function useTestEventPattern(instance: string) {
  return useMutation({
    mutationFn: ({ pattern, event }: { pattern: string; event: string }) =>
      eventBridge.testEventPattern(instance, pattern, event),
  })
}

/** Whether a rule's pattern matches an event (the whole envelope, as JSON); asks the instance. */
export function useRuleMatch(instance: string, rule: Rule, event: string) {
  return useQuery({
    queryKey: [...eventBridgeKeys.all(instance), "match", rule.name, event],
    queryFn: () => eventBridge.testEventPattern(instance, rule.eventPattern ?? "", event),
  })
}

export function useArchives(instance: string, busArn: string) {
  return useQuery({
    queryKey: [...eventBridgeKeys.all(instance), "archives", busArn],
    queryFn: () => eventBridge.listArchives(instance, busArn),
    // An archive's count moves as events arrive.
    refetchInterval: 10_000,
  })
}

export function useCreateArchive(instance: string, busArn: string) {
  return useChange(
    (archive: { name: string; pattern?: string }) =>
      eventBridge.createArchive(instance, busArn, archive),
    eventBridgeKeys.all(instance),
  )
}

export function useDeleteArchive(instance: string) {
  return useChange(
    (name: string) => eventBridge.deleteArchive(instance, name),
    eventBridgeKeys.all(instance),
  )
}

export function useStartReplay(instance: string) {
  return useMutation({
    mutationFn: (replay: {
      name: string
      archiveArn: string
      busArn: string
      start: Date
      end: Date
    }) => eventBridge.startReplay(instance, replay),
  })
}

/** A replay's state, polled while it's STARTING or RUNNING. */
export function useReplay(instance: string, name: string | undefined) {
  return useQuery({
    queryKey: [...eventBridgeKeys.all(instance), "replay", name ?? ""],
    queryFn: () => eventBridge.describeReplay(instance, name ?? ""),
    enabled: name !== undefined,
    refetchInterval: (q) =>
      q.state.data && ["STARTING", "RUNNING"].includes(q.state.data.state) ? 1_000 : false,
  })
}
