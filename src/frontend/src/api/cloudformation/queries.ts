// CloudFormation: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  cloudFormation,
  type StackChangeSetNew,
  type StackDriftDetection,
  type StackNew,
} from "./client"

const cfnKeys = {
  all: (instance: string) => ["cloudformation", instance] as const,
  stacks: (instance: string) => ["cloudformation", instance, "stacks"] as const,
  stack: (instance: string, stack: string) => ["cloudformation", instance, "stack", stack] as const,
  events: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "events"] as const,
  resources: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "resources"] as const,
  template: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "template"] as const,
  changeSets: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "change-sets"] as const,
  changeSet: (instance: string, stack: string, changeSet: string) =>
    ["cloudformation", instance, "stack", stack, "change-sets", changeSet] as const,
  drifts: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "drifts"] as const,
  coverage: (instance: string) => ["cloudformation", instance, "resource-type-coverage"] as const,
}

/** How often to look again while a stack or change set is changing. */
const cfnSettlingPollMs = 1_000

/** Whether a stack or change set status is one CloudFormation is still working through. */
export function stackIsSettling(status: string): boolean {
  return status.endsWith("_IN_PROGRESS") || status === "CREATE_PENDING"
}

/** Every stack on an instance, deleted ones included; polled while any is changing. */
export function useStacks(instance: string) {
  return useQuery({
    queryKey: cfnKeys.stacks(instance),
    queryFn: () => cloudFormation.listStacks(instance),
    refetchInterval: (q) =>
      q.state.data?.some((s) => stackIsSettling(s.status)) ? cfnSettlingPollMs : false,
  })
}

/** One stack; polled while it's changing. */
export function useStack(instance: string, stack: string) {
  return useQuery({
    queryKey: cfnKeys.stack(instance, stack),
    queryFn: () => cloudFormation.describeStack(instance, stack),
    refetchInterval: (q) =>
      q.state.data && stackIsSettling(q.state.data.status) ? cfnSettlingPollMs : false,
  })
}

/**
 * A stack's events, newest first, for the stack's current status: polled while
 * it's changing, and fetched again whenever the status changes.
 */
export function useStackEvents(instance: string, stack: string, status: string) {
  return useQuery({
    queryKey: [...cfnKeys.events(instance, stack), status],
    queryFn: () => cloudFormation.listEvents(instance, stack),
    refetchInterval: stackIsSettling(status) ? cfnSettlingPollMs : false,
    // Keep the rows shown while the next status's fetch runs.
    placeholderData: (previous) => previous,
  })
}

/**
 * A stack's resources, for the stack's current status: polled while it's
 * changing, and fetched again whenever the status changes.
 */
export function useStackResources(instance: string, stack: string, status: string) {
  return useQuery({
    queryKey: [...cfnKeys.resources(instance, stack), status],
    queryFn: () => cloudFormation.listResources(instance, stack),
    refetchInterval: stackIsSettling(status) ? cfnSettlingPollMs : false,
    placeholderData: (previous) => previous,
  })
}

/** A stack's template, as sent and as processed. */
export function useStackTemplate(instance: string, stack: string) {
  return useQuery({
    queryKey: cfnKeys.template(instance, stack),
    queryFn: () => cloudFormation.getTemplate(instance, stack),
  })
}

/** A stack's change sets; polled while one is being created. */
export function useStackChangeSets(instance: string, stack: string) {
  return useQuery({
    queryKey: cfnKeys.changeSets(instance, stack),
    queryFn: () => cloudFormation.listChangeSets(instance, stack),
    refetchInterval: (q) =>
      q.state.data?.some((c) => stackIsSettling(c.status)) ? cfnSettlingPollMs : false,
  })
}

/** One change set and its changes; polled while it's being created. */
export function useStackChangeSet(instance: string, stack: string, changeSet: string) {
  return useQuery({
    queryKey: cfnKeys.changeSet(instance, stack, changeSet),
    queryFn: () => cloudFormation.describeChangeSet(instance, stack, changeSet),
    refetchInterval: (q) =>
      q.state.data && stackIsSettling(q.state.data.status) ? cfnSettlingPollMs : false,
  })
}

/** What the last drift detection found for each of a stack's resources. */
export function useStackResourceDrifts(instance: string, stack: string) {
  return useQuery({
    queryKey: cfnKeys.drifts(instance, stack),
    queryFn: () => cloudFormation.resourceDrifts(instance, stack),
  })
}

/** The release's coverage of each resource type; null while the engine doesn't report it. */
export function useResourceTypeCoverage(instance: string) {
  return useQuery({
    queryKey: cfnKeys.coverage(instance),
    queryFn: () => cloudFormation.resourceTypeCoverage(instance),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** Any change to a stack refreshes every CloudFormation view of the instance. */
function useCfnMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: cfnKeys.all(instance) }),
  })
}

/** Checks a template: its parameters, the capabilities it needs, or what's wrong with it. */
export function useValidateTemplate(instance: string) {
  return useMutation({
    mutationFn: (templateBody: string) => cloudFormation.validateTemplate(instance, templateBody),
  })
}

/** Starts creating a stack. */
export function useCreateStack(instance: string) {
  return useCfnMutation(instance, (stack: StackNew) => cloudFormation.createStack(instance, stack))
}

/** Starts deleting a stack, keeping the named resources when its delete failed before. */
export function useDeleteStack(instance: string) {
  return useCfnMutation(
    instance,
    ({ stack, retainResources }: { stack: string; retainResources?: string[] }) =>
      cloudFormation.deleteStack(instance, stack, retainResources),
  )
}

/** Creates a change set for a new template. */
export function useCreateChangeSet(instance: string) {
  return useCfnMutation(instance, (changeSet: StackChangeSetNew) =>
    cloudFormation.createChangeSet(instance, changeSet),
  )
}

/** Applies a change set to its stack. */
export function useExecuteChangeSet(instance: string, stack: string) {
  return useCfnMutation(instance, (changeSet: string) =>
    cloudFormation.executeChangeSet(instance, stack, changeSet),
  )
}

/** Discards a change set. */
export function useDeleteChangeSet(instance: string, stack: string) {
  return useCfnMutation(instance, (changeSet: string) =>
    cloudFormation.deleteChangeSet(instance, stack, changeSet),
  )
}

/** How long to wait for a drift detection before giving up. */
const cfnDriftTimeoutMs = 60_000

/** Detects drift on a stack and waits until the detection settles. */
export function useDetectStackDrift(instance: string, stack: string) {
  return useCfnMutation(instance, async (): Promise<StackDriftDetection> => {
    const id = await cloudFormation.detectDrift(instance, stack)
    const deadline = Date.now() + cfnDriftTimeoutMs
    while (true) {
      const detection = await cloudFormation.driftDetection(instance, id)
      if (detection.status !== "DETECTION_IN_PROGRESS") {
        return detection
      }
      if (Date.now() > deadline) {
        throw new Error("Drift detection didn't finish within a minute")
      }
      await new Promise((resolve) => setTimeout(resolve, cfnSettlingPollMs))
    }
  })
}
