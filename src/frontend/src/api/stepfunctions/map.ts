// Step Functions: its outputs, as they cross in a call, in the shapes its
// console works with. Plain functions, no React, so `just test-web` tests
// them under plain Node.

import type { Jsonified, SFN } from "../sdk"

/** A state machine as ListStateMachines lists it; times as ISO 8601. */
export type StateMachineSummary = {
  name: string
  arn: string
  /** STANDARD or EXPRESS. */
  type: string
  created?: string
}

/** A state machine as DescribeStateMachine describes it. */
export type StateMachine = StateMachineSummary & {
  /** ACTIVE or DELETING. */
  status: string
  /** Its Amazon States Language, as JSON text. */
  definition: string
  roleArn: string
  description?: string
  /** Its logging level (OFF, ALL, ERROR, FATAL), and the log groups it writes to. */
  loggingLevel: string
  logGroups: string[]
  tracing: boolean
}

/** RUNNING, SUCCEEDED, FAILED, TIMED_OUT, ABORTED or PENDING_REDRIVE. */
export type ExecutionStatus = string

export type ExecutionSummary = {
  name: string
  arn: string
  status: ExecutionStatus
  started?: string
  stopped?: string
  redriveCount: number
}

export type Execution = ExecutionSummary & {
  stateMachineArn: string
  input?: string
  output?: string
  error?: string
  cause?: string
  /** REDRIVABLE, NOT_REDRIVABLE or REDRIVABLE_BY_MAP_RUN. */
  redriveStatus?: string
  redriveStatusReason?: string
}

/** What an Express state machine's synchronous run returned. */
export type SyncResult = {
  status: string
  output?: string
  error?: string
  cause?: string
  started?: string
  stopped?: string
}

/** What ValidateStateMachineDefinition found. */
export type Validation = {
  ok: boolean
  diagnostics: { severity: string; message: string; location?: string }[]
}

export function stateMachineSummary(m: Jsonified<SFN.StateMachineListItem>): StateMachineSummary {
  return {
    name: m.name ?? "",
    arn: m.stateMachineArn ?? "",
    type: m.type ?? "STANDARD",
    ...(m.creationDate !== undefined && { created: m.creationDate }),
  }
}

export function stateMachine(m: Jsonified<SFN.DescribeStateMachineOutput>): StateMachine {
  const groups = (m.loggingConfiguration?.destinations ?? [])
    .map((d) => d.cloudWatchLogsLogGroup?.logGroupArn)
    .filter((arn): arn is string => typeof arn === "string")
  return {
    name: m.name ?? "",
    arn: m.stateMachineArn ?? "",
    type: m.type ?? "STANDARD",
    ...(m.creationDate !== undefined && { created: m.creationDate }),
    status: m.status ?? "ACTIVE",
    definition: m.definition ?? "{}",
    roleArn: m.roleArn ?? "",
    ...(m.description && { description: m.description }),
    loggingLevel: m.loggingConfiguration?.level ?? "OFF",
    logGroups: groups,
    tracing: m.tracingConfiguration?.enabled ?? false,
  }
}

export function executionSummary(e: Jsonified<SFN.ExecutionListItem>): ExecutionSummary {
  return {
    name: e.name ?? "",
    arn: e.executionArn ?? "",
    status: e.status ?? "",
    ...(e.startDate !== undefined && { started: e.startDate }),
    ...(e.stopDate !== undefined && { stopped: e.stopDate }),
    redriveCount: e.redriveCount ?? 0,
  }
}

export function execution(e: Jsonified<SFN.DescribeExecutionOutput>): Execution {
  return {
    name: e.name ?? "",
    arn: e.executionArn ?? "",
    status: e.status ?? "",
    ...(e.startDate !== undefined && { started: e.startDate }),
    ...(e.stopDate !== undefined && { stopped: e.stopDate }),
    redriveCount: e.redriveCount ?? 0,
    stateMachineArn: e.stateMachineArn ?? "",
    ...(e.input !== undefined && { input: e.input }),
    ...(e.output !== undefined && { output: e.output }),
    ...(e.error && { error: e.error }),
    ...(e.cause && { cause: e.cause }),
    ...(e.redriveStatus && { redriveStatus: e.redriveStatus }),
    ...(e.redriveStatusReason && { redriveStatusReason: e.redriveStatusReason }),
  }
}

export function syncResult(r: Jsonified<SFN.StartSyncExecutionOutput>): SyncResult {
  return {
    status: r.status ?? "",
    ...(r.output !== undefined && { output: r.output }),
    ...(r.error && { error: r.error }),
    ...(r.cause && { cause: r.cause }),
    ...(r.startDate !== undefined && { started: r.startDate }),
    ...(r.stopDate !== undefined && { stopped: r.stopDate }),
  }
}

export function validation(v: Jsonified<SFN.ValidateStateMachineDefinitionOutput>): Validation {
  return {
    ok: v.result === "OK",
    diagnostics: (v.diagnostics ?? []).map((d) => ({
      severity: d.severity ?? "ERROR",
      message: d.message ?? "",
      ...(d.location && { location: d.location }),
    })),
  }
}

/** A state machine's execution's ARN, from the machine's ARN and the execution's name. */
export function executionArn(stateMachineArn: string, name: string): string {
  return `${stateMachineArn.replace(":stateMachine:", ":execution:")}:${name}`
}

/** Whether an execution has ended, so it no longer polls. */
export function executionEnded(status: ExecutionStatus): boolean {
  return status !== "RUNNING" && status !== "PENDING_REDRIVE"
}

/** Whether RedriveExecution can restart it: it failed, timed out or was stopped, and AWS says so. */
export function redrivable(e: Execution): boolean {
  return e.redriveStatus === "REDRIVABLE" && ["FAILED", "TIMED_OUT", "ABORTED"].includes(e.status)
}

/** How many executions ended in each status, for the list's counts. */
export function statusCounts(executions: ExecutionSummary[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const e of executions) counts[e.status] = (counts[e.status] ?? 0) + 1
  return counts
}

/** A JSON input's problem, or undefined when it parses: StartExecution takes JSON only. */
export function inputProblem(input: string): string | undefined {
  try {
    JSON.parse(input)
    return undefined
  } catch (err) {
    return `Not JSON: ${err instanceof Error ? err.message : String(err)}`
  }
}
