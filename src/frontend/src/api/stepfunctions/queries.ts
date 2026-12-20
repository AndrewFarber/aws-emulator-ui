// Step Functions: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Pair } from "../../components/pairs"
import { iam } from "../iam/client"
import { type NewStateMachine, stepFunctions } from "./client"
import { executionEnded } from "./map"

const sfnKeys = {
  all: (instance: string) => ["stepfunctions", instance] as const,
  machines: (instance: string) => ["stepfunctions", instance, "machines"] as const,
  machine: (instance: string, arn: string) => ["stepfunctions", instance, "machine", arn] as const,
  executions: (instance: string, arn: string) =>
    ["stepfunctions", instance, "executions", arn] as const,
  execution: (instance: string, arn: string) =>
    ["stepfunctions", instance, "execution", arn] as const,
  history: (instance: string, arn: string) => ["stepfunctions", instance, "history", arn] as const,
  tags: (instance: string, arn: string) => ["stepfunctions", instance, "tags", arn] as const,
  roles: (instance: string) => ["stepfunctions", instance, "roles"] as const,
}

/** How often a running execution, and its history, are read again. */
const runningPollMs = 1_000

/** How often a state machine's executions are listed again while one runs. */
const listPollMs = 3_000

export function useStateMachines(instance: string) {
  return useQuery({
    queryKey: sfnKeys.machines(instance),
    queryFn: () => stepFunctions.listStateMachines(instance),
  })
}

export function useStateMachine(instance: string, arn: string | undefined) {
  return useQuery({
    queryKey: sfnKeys.machine(instance, arn ?? ""),
    queryFn: () => stepFunctions.describeStateMachine(instance, arn ?? ""),
    enabled: arn !== undefined,
  })
}

/** A state machine's executions, newest first; listed again every 3 s while one runs. */
export function useExecutions(instance: string, arn: string | undefined, express: boolean) {
  return useQuery({
    queryKey: sfnKeys.executions(instance, arn ?? ""),
    queryFn: () => stepFunctions.listExecutions(instance, arn ?? ""),
    // An Express state machine's executions aren't listed: AWS keeps them in logs only.
    enabled: arn !== undefined && !express,
    refetchInterval: (q) =>
      q.state.data?.some((e) => !executionEnded(e.status)) ? listPollMs : false,
  })
}

/** An execution, read every second while it runs. */
export function useExecution(instance: string, arn: string) {
  return useQuery({
    queryKey: sfnKeys.execution(instance, arn),
    queryFn: () => stepFunctions.describeExecution(instance, arn),
    refetchInterval: (q) =>
      q.state.data && !executionEnded(q.state.data.status) ? runningPollMs : false,
  })
}

/** An execution's events, read every second while it runs, once more as it ends. */
export function useHistory(instance: string, arn: string, running: boolean) {
  return useQuery({
    queryKey: sfnKeys.history(instance, arn),
    queryFn: () => stepFunctions.history(instance, arn),
    refetchInterval: running ? runningPollMs : false,
  })
}

/** What an execution's change makes stale: it, its history and its machine's list. */
function useExecutionChanged(instance: string) {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: [...sfnKeys.all(instance), "execution"] }),
      qc.invalidateQueries({ queryKey: [...sfnKeys.all(instance), "history"] }),
      qc.invalidateQueries({ queryKey: [...sfnKeys.all(instance), "executions"] }),
    ])
}

export function useCreateStateMachine(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (m: NewStateMachine) => stepFunctions.createStateMachine(instance, m),
    onSettled: () => qc.invalidateQueries({ queryKey: sfnKeys.machines(instance) }),
  })
}

export function useUpdateDefinition(instance: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (definition: string) => stepFunctions.updateDefinition(instance, arn, definition),
    onSettled: () => qc.invalidateQueries({ queryKey: sfnKeys.machine(instance, arn) }),
  })
}

/** Checks a definition as it's typed, once it settles: ValidateStateMachineDefinition. */
export function useValidation(instance: string, definition: string, type: string) {
  return useQuery({
    queryKey: [...sfnKeys.all(instance), "validate", type, definition] as const,
    queryFn: () => stepFunctions.validate(instance, definition, type),
    enabled: definition.trim() !== "",
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })
}

export function useDeleteStateMachine(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => stepFunctions.deleteStateMachine(instance, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: sfnKeys.machines(instance) }),
  })
}

export function useStartExecution(instance: string, arn: string) {
  const changed = useExecutionChanged(instance)
  return useMutation({
    mutationFn: ({ input, name }: { input: string; name?: string }) =>
      stepFunctions.startExecution(instance, arn, input, name),
    onSettled: changed,
  })
}

export function useStartSyncExecution(instance: string, arn: string) {
  return useMutation({
    mutationFn: (input: string) => stepFunctions.startSyncExecution(instance, arn, input),
  })
}

export function useStopExecution(instance: string) {
  const changed = useExecutionChanged(instance)
  return useMutation({
    mutationFn: (arn: string) => stepFunctions.stopExecution(instance, arn),
    onSettled: changed,
  })
}

export function useRedriveExecution(instance: string) {
  const changed = useExecutionChanged(instance)
  return useMutation({
    mutationFn: (arn: string) => stepFunctions.redriveExecution(instance, arn),
    onSettled: changed,
  })
}

/** Answers a callback task: success with an output, or failure with an error and a cause. */
export function useSendTaskResult(instance: string) {
  const changed = useExecutionChanged(instance)
  return useMutation({
    mutationFn: (
      answer:
        | { token: string; success: true; output: string }
        | { token: string; success: false; error: string; cause: string },
    ) =>
      answer.success
        ? stepFunctions.sendTaskSuccess(instance, answer.token, answer.output)
        : stepFunctions.sendTaskFailure(instance, answer.token, answer.error, answer.cause),
    onSettled: changed,
  })
}

export function useMachineTags(instance: string, arn: string) {
  return useQuery({
    queryKey: sfnKeys.tags(instance, arn),
    queryFn: () => stepFunctions.tags(instance, arn),
  })
}

export function useSaveMachineTags(instance: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
      stepFunctions.saveTags(instance, arn, saved, next),
    onSettled: () => qc.invalidateQueries({ queryKey: sfnKeys.tags(instance, arn) }),
  })
}

/** Every IAM role, for picking a state machine's execution role. */
export function useRoles(instance: string) {
  return useQuery({ queryKey: sfnKeys.roles(instance), queryFn: () => iam.listRoles(instance) })
}

export function useCreateExecutionRole(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => stepFunctions.createExecutionRole(instance),
    onSettled: () => qc.invalidateQueries({ queryKey: sfnKeys.roles(instance) }),
  })
}
