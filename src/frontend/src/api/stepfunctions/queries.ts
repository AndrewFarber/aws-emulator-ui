// Step Functions: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { iam } from "../iam/client"
import { iamKeys } from "../iam/queries"
import { useChange } from "../queries"
import { executionRole, type NewStateMachine, stepFunctions } from "./client"
import { executionEnded } from "./map"

const sfnKeys = {
  all: (where: RegionParams) => ["stepfunctions", where] as const,
  machines: (where: RegionParams) => ["stepfunctions", where, "machines"] as const,
  machine: (where: RegionParams, arn: string) => ["stepfunctions", where, "machine", arn] as const,
  executions: (where: RegionParams, arn: string) =>
    ["stepfunctions", where, "executions", arn] as const,
  execution: (where: RegionParams, arn: string) =>
    ["stepfunctions", where, "execution", arn] as const,
  history: (where: RegionParams, arn: string) => ["stepfunctions", where, "history", arn] as const,
  tags: (where: RegionParams, arn: string) => ["stepfunctions", where, "tags", arn] as const,
  roles: (where: RegionParams) => ["stepfunctions", where, "roles"] as const,
}

/** How often a running execution, and its history, are read again. */
const runningPollMs = 1_000

/** How often a state machine's executions are listed again while one runs. */
const listPollMs = 3_000

export function useStateMachines(where: RegionParams) {
  return useQuery({
    queryKey: sfnKeys.machines(where),
    queryFn: () => stepFunctions.listStateMachines(where),
  })
}

export function useStateMachine(where: RegionParams, arn: string | undefined) {
  return useQuery({
    queryKey: sfnKeys.machine(where, arn ?? ""),
    queryFn: () => stepFunctions.describeStateMachine(where, arn ?? ""),
    enabled: arn !== undefined,
  })
}

/** A state machine's executions, newest first; listed again every 3 s while one runs. */
export function useExecutions(where: RegionParams, arn: string | undefined, express: boolean) {
  return useQuery({
    queryKey: sfnKeys.executions(where, arn ?? ""),
    queryFn: () => stepFunctions.listExecutions(where, arn ?? ""),
    // An Express state machine's executions aren't listed: AWS keeps them in logs only.
    enabled: arn !== undefined && !express,
    refetchInterval: (q) =>
      q.state.data?.some((e) => !executionEnded(e.status)) ? listPollMs : false,
  })
}

/** An execution, read every second while it runs. */
export function useExecution(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: sfnKeys.execution(where, arn),
    queryFn: () => stepFunctions.describeExecution(where, arn),
    refetchInterval: (q) =>
      q.state.data && !executionEnded(q.state.data.status) ? runningPollMs : false,
  })
}

/** An execution's events, read every second while it runs, once more as it ends. */
export function useHistory(where: RegionParams, arn: string, running: boolean) {
  return useQuery({
    queryKey: sfnKeys.history(where, arn),
    queryFn: () => stepFunctions.history(where, arn),
    refetchInterval: running ? runningPollMs : false,
  })
}

/** What an execution's change makes stale: it, its history and its machine's list. */
function useExecutionChanged(where: RegionParams) {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: [...sfnKeys.all(where), "execution"] }),
      qc.invalidateQueries({ queryKey: [...sfnKeys.all(where), "history"] }),
      qc.invalidateQueries({ queryKey: [...sfnKeys.all(where), "executions"] }),
    ])
}

export function useCreateStateMachine(where: RegionParams) {
  return useChange(
    (m: NewStateMachine) => stepFunctions.createStateMachine(where, m),
    sfnKeys.machines(where),
  )
}

export function useUpdateDefinition(where: RegionParams, arn: string) {
  return useChange(
    (definition: string) => stepFunctions.updateDefinition(where, arn, definition),
    sfnKeys.machine(where, arn),
  )
}

/** Checks a definition as it's typed, once it settles: ValidateStateMachineDefinition. */
export function useValidation(where: RegionParams, definition: string, type: string) {
  return useQuery({
    queryKey: [...sfnKeys.all(where), "validate", type, definition] as const,
    queryFn: () => stepFunctions.validate(where, definition, type),
    enabled: definition.trim() !== "",
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })
}

export function useDeleteStateMachine(where: RegionParams) {
  return useChange(
    (arn: string) => stepFunctions.deleteStateMachine(where, arn),
    sfnKeys.machines(where),
  )
}

export function useStartExecution(where: RegionParams, arn: string) {
  const changed = useExecutionChanged(where)
  return useMutation({
    mutationFn: ({ input, name }: { input: string; name?: string }) =>
      stepFunctions.startExecution(where, arn, input, name),
    onSettled: changed,
  })
}

export function useStartSyncExecution(where: RegionParams, arn: string) {
  return useMutation({
    mutationFn: (input: string) => stepFunctions.startSyncExecution(where, arn, input),
  })
}

export function useStopExecution(where: RegionParams) {
  const changed = useExecutionChanged(where)
  return useMutation({
    mutationFn: (arn: string) => stepFunctions.stopExecution(where, arn),
    onSettled: changed,
  })
}

export function useRedriveExecution(where: RegionParams) {
  const changed = useExecutionChanged(where)
  return useMutation({
    mutationFn: (arn: string) => stepFunctions.redriveExecution(where, arn),
    onSettled: changed,
  })
}

/** Answers a callback task: success with an output, or failure with an error and a cause. */
export function useSendTaskResult(where: RegionParams) {
  const changed = useExecutionChanged(where)
  return useMutation({
    mutationFn: (
      answer:
        | { token: string; success: true; output: string }
        | { token: string; success: false; error: string; cause: string },
    ) =>
      answer.success
        ? stepFunctions.sendTaskSuccess(where, answer.token, answer.output)
        : stepFunctions.sendTaskFailure(where, answer.token, answer.error, answer.cause),
    onSettled: changed,
  })
}

export function useMachineTags(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: sfnKeys.tags(where, arn),
    queryFn: () => stepFunctions.tags(where, arn),
  })
}

export function useSaveMachineTags(where: RegionParams, arn: string) {
  return useChange(
    ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
      stepFunctions.saveTags(where, arn, saved, next),
    sfnKeys.tags(where, arn),
  )
}

/** Every IAM role, for picking a state machine's execution role. */
export function useRoles(where: RegionParams) {
  return useQuery({ queryKey: sfnKeys.roles(where), queryFn: () => iam.listRoles(where) })
}

export function useCreateExecutionRole(where: RegionParams) {
  return useChange(
    () => iam.createServiceRole(where, executionRole),
    sfnKeys.roles(where),
    iamKeys.all(where),
  )
}
