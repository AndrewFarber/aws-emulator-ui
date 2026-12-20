// EventBridge Scheduler: its calls through the engine, with the AWS SDK's own
// types; and Run now, which calls a schedule's target itself.

import { sdkCall, textToBase64 } from "../client"
import { eventBridge } from "../eventbridge/client"
import { lambda } from "../lambda/client"
import type { EventBridge, IAM, Jsonified, Lambda, Scheduler, SFN, SNS, SQS } from "../sdk"
import { sns } from "../sns/client"
import { sqs } from "../sqs/client"
import { stepFunctions } from "../stepfunctions/client"
import { type Schedule, schedule, scheduleUpdate, stateUpdate } from "./map"
import { schedulerPrincipal, type TargetKind } from "./targets"

/** One Scheduler call, its input and output typed by the SDK. */
function schedulerCall<Input, Output>(
  instance: string,
  operation: string,
  input: Jsonified<Input>,
) {
  return sdkCall<Input, Output>(instance, "scheduler", operation, input)
}

/** The role the console creates for schedules, when asked. */
export const schedulerRoleName = "slipwork-scheduler"

/** A queue, function, topic, state machine or bus a schedule can target: its kind, name and ARN. */
export type Candidate = { kind: TargetKind["kind"]; name: string; arn: string }

/** What a new or edited schedule takes here. */
export type ScheduleForm = {
  name: string
  group: string
  expression: string
  timeZone: string
  targetArn: string
  roleArn: string
  input: string
  enabled: boolean
  deleteAfterCompletion: boolean
  description: string
}

function scheduleInput(f: ScheduleForm) {
  return {
    Name: f.name,
    GroupName: f.group,
    ScheduleExpression: f.expression.trim(),
    ScheduleExpressionTimezone: f.timeZone,
    FlexibleTimeWindow: { Mode: "OFF" as const },
    State: f.enabled ? ("ENABLED" as const) : ("DISABLED" as const),
    ActionAfterCompletion: f.deleteAfterCompletion ? ("DELETE" as const) : ("NONE" as const),
    ...(f.description && { Description: f.description }),
    Target: { Arn: f.targetArn, RoleArn: f.roleArn, ...(f.input && { Input: f.input }) },
  }
}

export const scheduler = {
  /** Every schedule, read whole (ListSchedules leaves out the expression). */
  async schedules(instance: string): Promise<Schedule[]> {
    const summaries: Jsonified<Scheduler.ScheduleSummary>[] = []
    let token: string | undefined
    do {
      const out = await schedulerCall<Scheduler.ListSchedulesInput, Scheduler.ListSchedulesOutput>(
        instance,
        "ListSchedules",
        token ? { NextToken: token } : {},
      )
      summaries.push(...(out.Schedules ?? []))
      token = out.NextToken
    } while (token)
    const all = await Promise.all(
      summaries.map((s) => scheduler.raw(instance, s.GroupName ?? "default", s.Name ?? "")),
    )
    return all.map(schedule).sort((a, b) => a.name.localeCompare(b.name))
  },

  /** A schedule as GetSchedule gives it, to read or to send back changed. */
  raw(instance: string, group: string, name: string) {
    return schedulerCall<Scheduler.GetScheduleInput, Scheduler.GetScheduleOutput>(
      instance,
      "GetSchedule",
      {
        Name: name,
        GroupName: group,
      },
    )
  },

  async schedule(instance: string, group: string, name: string): Promise<Schedule> {
    return schedule(await scheduler.raw(instance, group, name))
  },

  async create(instance: string, f: ScheduleForm): Promise<void> {
    await schedulerCall<Scheduler.CreateScheduleInput, Scheduler.CreateScheduleOutput>(
      instance,
      "CreateSchedule",
      scheduleInput(f),
    )
  },

  /** Saves the form over a schedule, keeping what the form doesn't edit. */
  async update(instance: string, f: ScheduleForm): Promise<void> {
    const current = await scheduler.raw(instance, f.group, f.name)
    await schedulerCall<Scheduler.UpdateScheduleInput, Scheduler.UpdateScheduleOutput>(
      instance,
      "UpdateSchedule",
      scheduleUpdate(current, f),
    )
  },

  /** Enables or disables a schedule, keeping the rest as it is. */
  async setState(instance: string, group: string, name: string, enabled: boolean): Promise<void> {
    const current = await scheduler.raw(instance, group, name)
    await schedulerCall<Scheduler.UpdateScheduleInput, Scheduler.UpdateScheduleOutput>(
      instance,
      "UpdateSchedule",
      stateUpdate(current, enabled ? "ENABLED" : "DISABLED"),
    )
  },

  async delete(instance: string, group: string, name: string): Promise<void> {
    await schedulerCall<Scheduler.DeleteScheduleInput, Scheduler.DeleteScheduleOutput>(
      instance,
      "DeleteSchedule",
      { Name: name, GroupName: group },
    )
  },

  async groups(instance: string): Promise<{ name: string; arn: string; state: string }[]> {
    const groups: { name: string; arn: string; state: string }[] = []
    let token: string | undefined
    do {
      const out = await schedulerCall<
        Scheduler.ListScheduleGroupsInput,
        Scheduler.ListScheduleGroupsOutput
      >(instance, "ListScheduleGroups", token ? { NextToken: token } : {})
      for (const g of out.ScheduleGroups ?? []) {
        groups.push({ name: g.Name ?? "", arn: g.Arn ?? "", state: g.State ?? "" })
      }
      token = out.NextToken
    } while (token)
    return groups.sort((a, b) => a.name.localeCompare(b.name))
  },

  async createGroup(instance: string, name: string): Promise<void> {
    await schedulerCall<Scheduler.CreateScheduleGroupInput, Scheduler.CreateScheduleGroupOutput>(
      instance,
      "CreateScheduleGroup",
      { Name: name },
    )
  },

  /** Deletes a group and every schedule in it. */
  async deleteGroup(instance: string, name: string): Promise<void> {
    await schedulerCall<Scheduler.DeleteScheduleGroupInput, Scheduler.DeleteScheduleGroupOutput>(
      instance,
      "DeleteScheduleGroup",
      { Name: name },
    )
  },

  /** What a schedule can target: queues, functions, topics, state machines, event buses. */
  async candidates(instance: string): Promise<Candidate[]> {
    const [queues, functions, topics, machines, buses] = await Promise.all([
      sqs.listQueues(instance),
      lambda.listFunctions(instance),
      sns.listTopics(instance),
      stepFunctions.listStateMachines(instance),
      eventBridge.listEventBuses(instance),
    ])
    const queueArns = await Promise.all(
      queues.map(async (q) => ({
        kind: "sqs" as const,
        name: q.name,
        arn: (await sqs.attributes(instance, q.url)).QueueArn ?? "",
      })),
    )
    return [
      ...queueArns,
      ...functions.map((f) => ({ kind: "lambda" as const, name: f.name, arn: f.arn })),
      ...topics.map((t) => ({ kind: "sns" as const, name: t.name, arn: t.arn })),
      ...machines.map((m) => ({ kind: "stepfunctions" as const, name: m.name, arn: m.arn })),
      ...buses.map((b) => ({ kind: "eventbridge" as const, name: b.name, arn: b.arn })),
    ]
  },

  /**
   * Calls a schedule's target itself, with its input: what the schedule would
   * deliver, sent now. Not a Scheduler invocation: the API has none.
   */
  async runNow(instance: string, s: Schedule, target: TargetKind): Promise<string> {
    const input = s.target.input ?? ""
    switch (target.kind) {
      case "sqs": {
        const url = await sqs.queueUrl(instance, target.name)
        await sdkCall<SQS.SendMessageRequest, SQS.SendMessageResult>(
          instance,
          "sqs",
          "SendMessage",
          {
            QueueUrl: url,
            MessageBody: input || "{}",
            ...(s.target.sqsGroupId && { MessageGroupId: s.target.sqsGroupId }),
          },
        )
        return `Sent the input to queue ${target.name}`
      }
      case "lambda": {
        await sdkCall<Lambda.InvocationRequest, Lambda.InvocationResponse>(
          instance,
          "lambda",
          "Invoke",
          {
            FunctionName: target.name,
            InvocationType: "Event",
            Payload: textToBase64(input || "{}"),
          },
        )
        return `Invoked function ${target.name} with the input`
      }
      case "sns":
        await sdkCall<SNS.PublishInput, SNS.PublishResponse>(instance, "sns", "Publish", {
          TopicArn: s.target.arn,
          Message: input || "{}",
        })
        return `Published the input to topic ${target.name}`
      case "stepfunctions":
        await sdkCall<SFN.StartExecutionInput, SFN.StartExecutionOutput>(
          instance,
          "sfn",
          "StartExecution",
          {
            stateMachineArn: s.target.arn,
            input: input || "{}",
          },
        )
        return `Started an execution of ${target.name}`
      case "eventbridge":
        await sdkCall<EventBridge.PutEventsRequest, EventBridge.PutEventsResponse>(
          instance,
          "eventbridge",
          "PutEvents",
          {
            Entries: [
              {
                EventBusName: s.target.arn,
                Source: s.target.eventSource ?? "slipwork.scheduler",
                DetailType: s.target.eventDetailType ?? "Scheduled Event",
                Detail: input || "{}",
              },
            ],
          },
        )
        return `Put an event on bus ${target.name}`
      default:
        throw new Error(
          "Run now calls queues, functions, topics, state machines and event buses only.",
        )
    }
  },

  /**
   * Creates the console's role for schedules: one Scheduler may assume, with
   * an inline policy allowing every action on this instance. Returns its ARN.
   */
  async createRole(instance: string): Promise<string> {
    const out = await sdkCall<IAM.CreateRoleRequest, IAM.CreateRoleResponse>(
      instance,
      "iam",
      "CreateRole",
      {
        RoleName: schedulerRoleName,
        AssumeRolePolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Principal: { Service: schedulerPrincipal },
              Action: "sts:AssumeRole",
            },
          ],
        }),
        Description:
          "Lets EventBridge Scheduler call any service on this instance (made by Slipwork)",
      },
    )
    const roleArn = out.Role?.Arn
    if (!roleArn) throw new Error(`IAM returned no ARN for the new role ${schedulerRoleName}`)
    await sdkCall<IAM.PutRolePolicyRequest, object>(instance, "iam", "PutRolePolicy", {
      RoleName: schedulerRoleName,
      PolicyName: "call-any-service",
      PolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: [{ Effect: "Allow", Action: "*", Resource: "*" }],
      }),
    })
    return roleArn
  },
}
