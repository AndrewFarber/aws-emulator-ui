// Step Functions: its calls through the engine, with the AWS SDK's own types.

import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { sdkCall } from "../client"
import type { ServiceRole } from "../iam/client"
import { anyActionPolicy } from "../iam/policies"
import type { Jsonified, SFN } from "../sdk"
import type { HistoryEvent } from "./history"
import {
  type Execution,
  type ExecutionSummary,
  execution,
  executionSummary,
  type StateMachine,
  type StateMachineSummary,
  type SyncResult,
  stateMachine,
  stateMachineSummary,
  statesPrincipal,
  syncResult,
  type Validation,
  validation,
} from "./map"

/** The most events an execution's page reads: AWS keeps up to 25,000. */
const historyLimit = 5_000

/** The most executions a state machine's list reads. */
const executionsLimit = 5_000

/** The role the console creates for state machines, when asked. */
export const executionRoleName = "emulator-ui-step-functions"

/** The console's execution role: Step Functions may assume it, and call any service here. */
export const executionRole: ServiceRole = {
  name: executionRoleName,
  service: statesPrincipal,
  description: "Lets Step Functions call any service on this instance (made by AWS Emulator UI)",
  permissions: { inlinePolicy: "call-any-service", document: anyActionPolicy },
}

/** One Step Functions call, its input and output typed by the SDK. */
function sfn<Input, Output>(where: RegionParams, operation: string, input: Jsonified<Input>) {
  return sdkCall<Input, Output>(where, "sfn", operation, input)
}

/** What a new state machine takes here. */
export type NewStateMachine = {
  name: string
  type: "STANDARD" | "EXPRESS"
  definition: string
  roleArn: string
}

export const stepFunctions = {
  async listStateMachines(where: RegionParams): Promise<StateMachineSummary[]> {
    const machines: StateMachineSummary[] = []
    let nextToken: string | undefined
    do {
      const out = await sfn<SFN.ListStateMachinesInput, SFN.ListStateMachinesOutput>(
        where,
        "ListStateMachines",
        nextToken ? { nextToken } : {},
      )
      machines.push(...(out.stateMachines ?? []).map(stateMachineSummary))
      nextToken = out.nextToken
    } while (nextToken)
    return machines.sort((a, b) => a.name.localeCompare(b.name))
  },

  async describeStateMachine(where: RegionParams, arn: string): Promise<StateMachine> {
    const out = await sfn<SFN.DescribeStateMachineInput, SFN.DescribeStateMachineOutput>(
      where,
      "DescribeStateMachine",
      { stateMachineArn: arn },
    )
    return stateMachine(out)
  },

  async createStateMachine(where: RegionParams, m: NewStateMachine): Promise<string> {
    const out = await sfn<SFN.CreateStateMachineInput, SFN.CreateStateMachineOutput>(
      where,
      "CreateStateMachine",
      { name: m.name, type: m.type, definition: m.definition, roleArn: m.roleArn },
    )
    return out.stateMachineArn ?? ""
  },

  async updateDefinition(where: RegionParams, arn: string, definition: string): Promise<void> {
    await sfn<SFN.UpdateStateMachineInput, SFN.UpdateStateMachineOutput>(
      where,
      "UpdateStateMachine",
      { stateMachineArn: arn, definition },
    )
  },

  async validate(where: RegionParams, definition: string, type: string): Promise<Validation> {
    const out = await sfn<
      SFN.ValidateStateMachineDefinitionInput,
      SFN.ValidateStateMachineDefinitionOutput
    >(where, "ValidateStateMachineDefinition", {
      definition,
      type: type === "EXPRESS" ? "EXPRESS" : "STANDARD",
    })
    return validation(out)
  },

  async deleteStateMachine(where: RegionParams, arn: string): Promise<void> {
    await sfn<SFN.DeleteStateMachineInput, SFN.DeleteStateMachineOutput>(
      where,
      "DeleteStateMachine",
      { stateMachineArn: arn },
    )
  },

  /** A state machine's executions, newest first, every page up to 5,000 of them. */
  async listExecutions(where: RegionParams, arn: string): Promise<ExecutionSummary[]> {
    const executions: ExecutionSummary[] = []
    let nextToken: string | undefined
    do {
      const out = await sfn<SFN.ListExecutionsInput, SFN.ListExecutionsOutput>(
        where,
        "ListExecutions",
        { stateMachineArn: arn, maxResults: 1000, ...(nextToken && { nextToken }) },
      )
      executions.push(...(out.executions ?? []).map(executionSummary))
      nextToken = out.nextToken
    } while (nextToken && executions.length < executionsLimit)
    return executions
  },

  async describeExecution(where: RegionParams, arn: string): Promise<Execution> {
    const out = await sfn<SFN.DescribeExecutionInput, SFN.DescribeExecutionOutput>(
      where,
      "DescribeExecution",
      { executionArn: arn },
    )
    return execution(out)
  },

  /** An execution's events, oldest first, up to 5,000 of them. */
  async history(where: RegionParams, arn: string): Promise<HistoryEvent[]> {
    const events: HistoryEvent[] = []
    let nextToken: string | undefined
    do {
      const out = await sfn<SFN.GetExecutionHistoryInput, SFN.GetExecutionHistoryOutput>(
        where,
        "GetExecutionHistory",
        { executionArn: arn, maxResults: 1000, ...(nextToken && { nextToken }) },
      )
      events.push(...(out.events ?? []))
      nextToken = out.nextToken
    } while (nextToken && events.length < historyLimit)
    return events
  },

  /** Starts an execution; returns its ARN. */
  async startExecution(
    where: RegionParams,
    arn: string,
    input: string,
    name: string | undefined,
  ): Promise<string> {
    const out = await sfn<SFN.StartExecutionInput, SFN.StartExecutionOutput>(
      where,
      "StartExecution",
      { stateMachineArn: arn, input, ...(name && { name }) },
    )
    return out.executionArn ?? ""
  },

  /** Runs an Express state machine and waits for its result. */
  async startSyncExecution(where: RegionParams, arn: string, input: string): Promise<SyncResult> {
    const out = await sfn<SFN.StartSyncExecutionInput, SFN.StartSyncExecutionOutput>(
      where,
      "StartSyncExecution",
      { stateMachineArn: arn, input },
    )
    return syncResult(out)
  },

  async stopExecution(where: RegionParams, arn: string): Promise<void> {
    await sfn<SFN.StopExecutionInput, SFN.StopExecutionOutput>(where, "StopExecution", {
      executionArn: arn,
      error: "Stopped",
      cause: "Stopped from AWS Emulator UI",
    })
  },

  async redriveExecution(where: RegionParams, arn: string): Promise<void> {
    await sfn<SFN.RedriveExecutionInput, SFN.RedriveExecutionOutput>(where, "RedriveExecution", {
      executionArn: arn,
    })
  },

  async sendTaskSuccess(where: RegionParams, token: string, output: string): Promise<void> {
    await sfn<SFN.SendTaskSuccessInput, SFN.SendTaskSuccessOutput>(where, "SendTaskSuccess", {
      taskToken: token,
      output,
    })
  },

  async sendTaskFailure(
    where: RegionParams,
    token: string,
    error: string,
    cause: string,
  ): Promise<void> {
    await sfn<SFN.SendTaskFailureInput, SFN.SendTaskFailureOutput>(where, "SendTaskFailure", {
      taskToken: token,
      ...(error && { error }),
      ...(cause && { cause }),
    })
  },

  async tags(where: RegionParams, arn: string): Promise<Pair[]> {
    const out = await sfn<SFN.ListTagsForResourceInput, SFN.ListTagsForResourceOutput>(
      where,
      "ListTagsForResource",
      { resourceArn: arn },
    )
    return (out.tags ?? [])
      .map((t) => ({ key: t.key ?? "", value: t.value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key))
  },

  /** Untags what's gone, then tags what's new or changed. */
  async saveTags(where: RegionParams, arn: string, saved: Pair[], next: Pair[]): Promise<void> {
    const nextKeys = new Set(next.map((p) => p.key.trim()))
    const removed = saved.map((p) => p.key).filter((key) => !nextKeys.has(key))
    const set = next
      .filter((p) => !saved.some((s) => s.key === p.key.trim() && s.value === p.value))
      .map((p) => ({ key: p.key.trim(), value: p.value }))
    if (removed.length > 0) {
      await sfn<SFN.UntagResourceInput, SFN.UntagResourceOutput>(where, "UntagResource", {
        resourceArn: arn,
        tagKeys: removed,
      })
    }
    if (set.length > 0) {
      await sfn<SFN.TagResourceInput, SFN.TagResourceOutput>(where, "TagResource", {
        resourceArn: arn,
        tags: set,
      })
    }
  },
}
