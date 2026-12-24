// CloudFormation: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import {
  cloudFormation,
  type StackChangeSetNew,
  type StackDriftDetection,
  type StackNew,
} from "./client"

const cfnKeys = {
  all: (where: RegionParams) => ["cloudformation", where] as const,
  stacks: (where: RegionParams) => ["cloudformation", where, "stacks"] as const,
  stack: (where: RegionParams, stack: string) => ["cloudformation", where, "stack", stack] as const,
  events: (where: RegionParams, stack: string) =>
    ["cloudformation", where, "stack", stack, "events"] as const,
  resources: (where: RegionParams, stack: string) =>
    ["cloudformation", where, "stack", stack, "resources"] as const,
  template: (where: RegionParams, stack: string) =>
    ["cloudformation", where, "stack", stack, "template"] as const,
  changeSets: (where: RegionParams, stack: string) =>
    ["cloudformation", where, "stack", stack, "change-sets"] as const,
  changeSet: (where: RegionParams, stack: string, changeSet: string) =>
    ["cloudformation", where, "stack", stack, "change-sets", changeSet] as const,
  drifts: (where: RegionParams, stack: string) =>
    ["cloudformation", where, "stack", stack, "drifts"] as const,
  coverage: (where: RegionParams) => ["cloudformation", where, "resource-type-coverage"] as const,
}

/** How often to look again while a stack or change set is changing. */
const cfnSettlingPollMs = 1_000

/** Whether a stack or change set status is one CloudFormation is still working through. */
export function stackIsSettling(status: string): boolean {
  return status.endsWith("_IN_PROGRESS") || status === "CREATE_PENDING"
}

/** Every stack on an instance, deleted ones included; polled while any is changing. */
export function useStacks(where: RegionParams) {
  return useQuery({
    queryKey: cfnKeys.stacks(where),
    queryFn: () => cloudFormation.listStacks(where),
    refetchInterval: (q) =>
      q.state.data?.some((s) => stackIsSettling(s.status)) ? cfnSettlingPollMs : false,
  })
}

/** One stack; polled while it's changing. */
export function useStack(where: RegionParams, stack: string) {
  return useQuery({
    queryKey: cfnKeys.stack(where, stack),
    queryFn: () => cloudFormation.describeStack(where, stack),
    refetchInterval: (q) =>
      q.state.data && stackIsSettling(q.state.data.status) ? cfnSettlingPollMs : false,
  })
}

/**
 * A stack's events, newest first, for the stack's current status: polled while
 * it's changing, and fetched again whenever the status changes.
 */
export function useStackEvents(where: RegionParams, stack: string, status: string) {
  return useQuery({
    queryKey: [...cfnKeys.events(where, stack), status],
    queryFn: () => cloudFormation.listEvents(where, stack),
    refetchInterval: stackIsSettling(status) ? cfnSettlingPollMs : false,
    // Keep the rows shown while the next status's fetch runs.
    placeholderData: (previous) => previous,
  })
}

/**
 * A stack's resources, for the stack's current status: polled while it's
 * changing, and fetched again whenever the status changes.
 */
export function useStackResources(where: RegionParams, stack: string, status: string) {
  return useQuery({
    queryKey: [...cfnKeys.resources(where, stack), status],
    queryFn: () => cloudFormation.listResources(where, stack),
    refetchInterval: stackIsSettling(status) ? cfnSettlingPollMs : false,
    placeholderData: (previous) => previous,
  })
}

/** A stack's template, as sent and as processed. */
export function useStackTemplate(where: RegionParams, stack: string) {
  return useQuery({
    queryKey: cfnKeys.template(where, stack),
    queryFn: () => cloudFormation.getTemplate(where, stack),
  })
}

/** A stack's change sets; polled while one is being created. */
export function useStackChangeSets(where: RegionParams, stack: string) {
  return useQuery({
    queryKey: cfnKeys.changeSets(where, stack),
    queryFn: () => cloudFormation.listChangeSets(where, stack),
    refetchInterval: (q) =>
      q.state.data?.some((c) => stackIsSettling(c.status)) ? cfnSettlingPollMs : false,
  })
}

/** One change set and its changes; polled while it's being created. */
export function useStackChangeSet(where: RegionParams, stack: string, changeSet: string) {
  return useQuery({
    queryKey: cfnKeys.changeSet(where, stack, changeSet),
    queryFn: () => cloudFormation.describeChangeSet(where, stack, changeSet),
    refetchInterval: (q) =>
      q.state.data && stackIsSettling(q.state.data.status) ? cfnSettlingPollMs : false,
  })
}

/** What the last drift detection found for each of a stack's resources. */
export function useStackResourceDrifts(where: RegionParams, stack: string) {
  return useQuery({
    queryKey: cfnKeys.drifts(where, stack),
    queryFn: () => cloudFormation.resourceDrifts(where, stack),
  })
}

/** The release's coverage of each resource type; null while the engine doesn't report it. */
export function useResourceTypeCoverage(where: RegionParams) {
  return useQuery({
    queryKey: cfnKeys.coverage(where),
    queryFn: () => cloudFormation.resourceTypeCoverage(where.instance),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** Checks a template: its parameters, the capabilities it needs, or what's wrong with it. */
export function useValidateTemplate(where: RegionParams) {
  return useMutation({
    mutationFn: (templateBody: string) => cloudFormation.validateTemplate(where, templateBody),
  })
}

/** Starts creating a stack. */
export function useCreateStack(where: RegionParams) {
  return useChange(
    (stack: StackNew) => cloudFormation.createStack(where, stack),
    cfnKeys.all(where),
  )
}

/** Starts deleting a stack, keeping the named resources when its delete failed before. */
export function useDeleteStack(where: RegionParams) {
  return useChange(
    ({ stack, retainResources }: { stack: string; retainResources?: string[] }) =>
      cloudFormation.deleteStack(where, stack, retainResources),
    cfnKeys.all(where),
  )
}

/** Creates a change set for a new template. */
export function useCreateChangeSet(where: RegionParams) {
  return useChange(
    (changeSet: StackChangeSetNew) => cloudFormation.createChangeSet(where, changeSet),
    cfnKeys.all(where),
  )
}

/** Applies a change set to its stack. */
export function useExecuteChangeSet(where: RegionParams, stack: string) {
  return useChange(
    (changeSet: string) => cloudFormation.executeChangeSet(where, stack, changeSet),
    cfnKeys.all(where),
  )
}

/** Discards a change set. */
export function useDeleteChangeSet(where: RegionParams, stack: string) {
  return useChange(
    (changeSet: string) => cloudFormation.deleteChangeSet(where, stack, changeSet),
    cfnKeys.all(where),
  )
}

/** How long to wait for a drift detection before giving up. */
const cfnDriftTimeoutMs = 60_000

/** Detects drift on a stack and waits until the detection settles. */
export function useDetectStackDrift(where: RegionParams, stack: string) {
  return useChange(async (): Promise<StackDriftDetection> => {
    const id = await cloudFormation.detectDrift(where, stack)
    const deadline = Date.now() + cfnDriftTimeoutMs
    while (true) {
      const detection = await cloudFormation.driftDetection(where, id)
      if (detection.status !== "DETECTION_IN_PROGRESS") {
        return detection
      }
      if (Date.now() > deadline) {
        throw new Error("Drift detection didn't finish within a minute")
      }
      await new Promise((resolve) => setTimeout(resolve, cfnSettlingPollMs))
    }
  }, cfnKeys.all(where))
}
