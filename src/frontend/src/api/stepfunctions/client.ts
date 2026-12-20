// Step Functions: its calls through the engine, with the AWS SDK's own types.

import type { Pair } from "@/components/pairs"
import { sdkCall } from "../client"
import type { IAM, Jsonified, SFN } from "../sdk"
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
export const executionRoleName = "slipwork-step-functions"

/** One Step Functions call, its input and output typed by the SDK. */
function sfn<Input, Output>(instance: string, operation: string, input: Jsonified<Input>) {
  return sdkCall<Input, Output>(instance, "sfn", operation, input)
}

/** What a new state machine takes here. */
export type NewStateMachine = {
  name: string
  type: "STANDARD" | "EXPRESS"
  definition: string
  roleArn: string
}

export const stepFunctions = {
  async listStateMachines(instance: string): Promise<StateMachineSummary[]> {
    const machines: StateMachineSummary[] = []
    let nextToken: string | undefined
    do {
      const out = await sfn<SFN.ListStateMachinesInput, SFN.ListStateMachinesOutput>(
        instance,
        "ListStateMachines",
        nextToken ? { nextToken } : {},
      )
      machines.push(...(out.stateMachines ?? []).map(stateMachineSummary))
      nextToken = out.nextToken
    } while (nextToken)
    return machines.sort((a, b) => a.name.localeCompare(b.name))
  },

  async describeStateMachine(instance: string, arn: string): Promise<StateMachine> {
    const out = await sfn<SFN.DescribeStateMachineInput, SFN.DescribeStateMachineOutput>(
      instance,
      "DescribeStateMachine",
      { stateMachineArn: arn },
    )
    return stateMachine(out)
  },

  async createStateMachine(instance: string, m: NewStateMachine): Promise<string> {
    const out = await sfn<SFN.CreateStateMachineInput, SFN.CreateStateMachineOutput>(
      instance,
      "CreateStateMachine",
      { name: m.name, type: m.type, definition: m.definition, roleArn: m.roleArn },
    )
    return out.stateMachineArn ?? ""
  },

  async updateDefinition(instance: string, arn: string, definition: string): Promise<void> {
    await sfn<SFN.UpdateStateMachineInput, SFN.UpdateStateMachineOutput>(
      instance,
      "UpdateStateMachine",
      { stateMachineArn: arn, definition },
    )
  },

  async validate(instance: string, definition: string, type: string): Promise<Validation> {
    const out = await sfn<
      SFN.ValidateStateMachineDefinitionInput,
      SFN.ValidateStateMachineDefinitionOutput
    >(instance, "ValidateStateMachineDefinition", {
      definition,
      type: type === "EXPRESS" ? "EXPRESS" : "STANDARD",
    })
    return validation(out)
  },

  async deleteStateMachine(instance: string, arn: string): Promise<void> {
    await sfn<SFN.DeleteStateMachineInput, SFN.DeleteStateMachineOutput>(
      instance,
      "DeleteStateMachine",
      { stateMachineArn: arn },
    )
  },

  /** A state machine's executions, newest first, every page up to 5,000 of them. */
  async listExecutions(instance: string, arn: string): Promise<ExecutionSummary[]> {
    const executions: ExecutionSummary[] = []
    let nextToken: string | undefined
    do {
      const out = await sfn<SFN.ListExecutionsInput, SFN.ListExecutionsOutput>(
        instance,
        "ListExecutions",
        { stateMachineArn: arn, maxResults: 1000, ...(nextToken && { nextToken }) },
      )
      executions.push(...(out.executions ?? []).map(executionSummary))
      nextToken = out.nextToken
    } while (nextToken && executions.length < executionsLimit)
    return executions
  },

  async describeExecution(instance: string, arn: string): Promise<Execution> {
    const out = await sfn<SFN.DescribeExecutionInput, SFN.DescribeExecutionOutput>(
      instance,
      "DescribeExecution",
      { executionArn: arn },
    )
    return execution(out)
  },

  /** An execution's events, oldest first, up to 5,000 of them. */
  async history(instance: string, arn: string): Promise<HistoryEvent[]> {
    const events: HistoryEvent[] = []
    let nextToken: string | undefined
    do {
      const out = await sfn<SFN.GetExecutionHistoryInput, SFN.GetExecutionHistoryOutput>(
        instance,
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
    instance: string,
    arn: string,
    input: string,
    name: string | undefined,
  ): Promise<string> {
    const out = await sfn<SFN.StartExecutionInput, SFN.StartExecutionOutput>(
      instance,
      "StartExecution",
      { stateMachineArn: arn, input, ...(name && { name }) },
    )
    return out.executionArn ?? ""
  },

  /** Runs an Express state machine and waits for its result. */
  async startSyncExecution(instance: string, arn: string, input: string): Promise<SyncResult> {
    const out = await sfn<SFN.StartSyncExecutionInput, SFN.StartSyncExecutionOutput>(
      instance,
      "StartSyncExecution",
      { stateMachineArn: arn, input },
    )
    return syncResult(out)
  },

  async stopExecution(instance: string, arn: string): Promise<void> {
    await sfn<SFN.StopExecutionInput, SFN.StopExecutionOutput>(instance, "StopExecution", {
      executionArn: arn,
      error: "Stopped",
      cause: "Stopped from Slipwork",
    })
  },

  async redriveExecution(instance: string, arn: string): Promise<void> {
    await sfn<SFN.RedriveExecutionInput, SFN.RedriveExecutionOutput>(instance, "RedriveExecution", {
      executionArn: arn,
    })
  },

  async sendTaskSuccess(instance: string, token: string, output: string): Promise<void> {
    await sfn<SFN.SendTaskSuccessInput, SFN.SendTaskSuccessOutput>(instance, "SendTaskSuccess", {
      taskToken: token,
      output,
    })
  },

  async sendTaskFailure(
    instance: string,
    token: string,
    error: string,
    cause: string,
  ): Promise<void> {
    await sfn<SFN.SendTaskFailureInput, SFN.SendTaskFailureOutput>(instance, "SendTaskFailure", {
      taskToken: token,
      ...(error && { error }),
      ...(cause && { cause }),
    })
  },

  async tags(instance: string, arn: string): Promise<Pair[]> {
    const out = await sfn<SFN.ListTagsForResourceInput, SFN.ListTagsForResourceOutput>(
      instance,
      "ListTagsForResource",
      { resourceArn: arn },
    )
    return (out.tags ?? [])
      .map((t) => ({ key: t.key ?? "", value: t.value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key))
  },

  /** Untags what's gone, then tags what's new or changed. */
  async saveTags(instance: string, arn: string, saved: Pair[], next: Pair[]): Promise<void> {
    const nextKeys = new Set(next.map((p) => p.key.trim()))
    const removed = saved.map((p) => p.key).filter((key) => !nextKeys.has(key))
    const set = next
      .filter((p) => !saved.some((s) => s.key === p.key.trim() && s.value === p.value))
      .map((p) => ({ key: p.key.trim(), value: p.value }))
    if (removed.length > 0) {
      await sfn<SFN.UntagResourceInput, SFN.UntagResourceOutput>(instance, "UntagResource", {
        resourceArn: arn,
        tagKeys: removed,
      })
    }
    if (set.length > 0) {
      await sfn<SFN.TagResourceInput, SFN.TagResourceOutput>(instance, "TagResource", {
        resourceArn: arn,
        tags: set,
      })
    }
  },

  /**
   * Creates the console's execution role: one Step Functions may assume, with
   * an inline policy allowing every action on this instance. Returns its ARN.
   */
  async createExecutionRole(instance: string): Promise<string> {
    const out = await sdkCall<IAM.CreateRoleRequest, IAM.CreateRoleResponse>(
      instance,
      "iam",
      "CreateRole",
      {
        RoleName: executionRoleName,
        AssumeRolePolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Principal: { Service: statesPrincipal },
              Action: "sts:AssumeRole",
            },
          ],
        }),
        Description: "Lets Step Functions call any service on this instance (made by Slipwork)",
      },
    )
    const roleArn = out.Role?.Arn
    if (!roleArn) throw new Error(`IAM returned no ARN for the new role ${executionRoleName}`)
    await sdkCall<IAM.PutRolePolicyRequest, object>(instance, "iam", "PutRolePolicy", {
      RoleName: executionRoleName,
      PolicyName: "call-any-service",
      PolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: [{ Effect: "Allow", Action: "*", Resource: "*" }],
      }),
    })
    return roleArn
  },
}
