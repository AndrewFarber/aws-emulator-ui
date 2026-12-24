// EventBridge Scheduler: its calls through the engine, with the AWS SDK's own
// types; and Run now, which calls a schedule's target itself.

import type { RegionParams } from "@/api/types"
import { sdkCall } from "../client"
import { eventBridge } from "../eventbridge/client"
import type { ServiceRole } from "../iam/client"
import { anyActionPolicy } from "../iam/policies"
import { lambda } from "../lambda/client"
import type { Jsonified, Scheduler } from "../sdk"
import { sns } from "../sns/client"
import { sqs } from "../sqs/client"
import { stepFunctions } from "../stepfunctions/client"
import { type Schedule, schedule, scheduleUpdate, stateUpdate } from "./map"
import { schedulerPrincipal, type TargetKind } from "./targets"

/** One Scheduler call, its input and output typed by the SDK. */
function schedulerCall<Input, Output>(
  where: RegionParams,
  operation: string,
  input: Jsonified<Input>,
) {
  return sdkCall<Input, Output>(where, "scheduler", operation, input)
}

/** The role the console creates for schedules, when asked. */
export const schedulerRoleName = "emulator-ui-scheduler"

/** The console's role for schedules: Scheduler may assume it, and call any service here. */
export const schedulerRole: ServiceRole = {
  name: schedulerRoleName,
  service: schedulerPrincipal,
  description:
    "Lets EventBridge Scheduler call any service on this instance (made by AWS Emulator UI)",
  permissions: { inlinePolicy: "call-any-service", document: anyActionPolicy },
}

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
  async schedules(where: RegionParams): Promise<Schedule[]> {
    const summaries: Jsonified<Scheduler.ScheduleSummary>[] = []
    let token: string | undefined
    do {
      const out = await schedulerCall<Scheduler.ListSchedulesInput, Scheduler.ListSchedulesOutput>(
        where,
        "ListSchedules",
        token ? { NextToken: token } : {},
      )
      summaries.push(...(out.Schedules ?? []))
      token = out.NextToken
    } while (token)
    const all = await Promise.all(
      summaries.map((s) => scheduler.raw(where, s.GroupName ?? "default", s.Name ?? "")),
    )
    return all.map(schedule).sort((a, b) => a.name.localeCompare(b.name))
  },

  /** A schedule as GetSchedule gives it, to read or to send back changed. */
  raw(where: RegionParams, group: string, name: string) {
    return schedulerCall<Scheduler.GetScheduleInput, Scheduler.GetScheduleOutput>(
      where,
      "GetSchedule",
      {
        Name: name,
        GroupName: group,
      },
    )
  },

  async schedule(where: RegionParams, group: string, name: string): Promise<Schedule> {
    return schedule(await scheduler.raw(where, group, name))
  },

  async create(where: RegionParams, f: ScheduleForm): Promise<void> {
    await schedulerCall<Scheduler.CreateScheduleInput, Scheduler.CreateScheduleOutput>(
      where,
      "CreateSchedule",
      scheduleInput(f),
    )
  },

  /** Saves the form over a schedule, keeping what the form doesn't edit. */
  async update(where: RegionParams, f: ScheduleForm): Promise<void> {
    const current = await scheduler.raw(where, f.group, f.name)
    await schedulerCall<Scheduler.UpdateScheduleInput, Scheduler.UpdateScheduleOutput>(
      where,
      "UpdateSchedule",
      scheduleUpdate(current, f),
    )
  },

  /** Enables or disables a schedule, keeping the rest as it is. */
  async setState(
    where: RegionParams,
    group: string,
    name: string,
    enabled: boolean,
  ): Promise<void> {
    const current = await scheduler.raw(where, group, name)
    await schedulerCall<Scheduler.UpdateScheduleInput, Scheduler.UpdateScheduleOutput>(
      where,
      "UpdateSchedule",
      stateUpdate(current, enabled ? "ENABLED" : "DISABLED"),
    )
  },

  async delete(where: RegionParams, group: string, name: string): Promise<void> {
    await schedulerCall<Scheduler.DeleteScheduleInput, Scheduler.DeleteScheduleOutput>(
      where,
      "DeleteSchedule",
      { Name: name, GroupName: group },
    )
  },

  async groups(where: RegionParams): Promise<{ name: string; arn: string; state: string }[]> {
    const groups: { name: string; arn: string; state: string }[] = []
    let token: string | undefined
    do {
      const out = await schedulerCall<
        Scheduler.ListScheduleGroupsInput,
        Scheduler.ListScheduleGroupsOutput
      >(where, "ListScheduleGroups", token ? { NextToken: token } : {})
      for (const g of out.ScheduleGroups ?? []) {
        groups.push({ name: g.Name ?? "", arn: g.Arn ?? "", state: g.State ?? "" })
      }
      token = out.NextToken
    } while (token)
    return groups.sort((a, b) => a.name.localeCompare(b.name))
  },

  async createGroup(where: RegionParams, name: string): Promise<void> {
    await schedulerCall<Scheduler.CreateScheduleGroupInput, Scheduler.CreateScheduleGroupOutput>(
      where,
      "CreateScheduleGroup",
      { Name: name },
    )
  },

  /** Deletes a group and every schedule in it. */
  async deleteGroup(where: RegionParams, name: string): Promise<void> {
    await schedulerCall<Scheduler.DeleteScheduleGroupInput, Scheduler.DeleteScheduleGroupOutput>(
      where,
      "DeleteScheduleGroup",
      { Name: name },
    )
  },

  /** What a schedule can target: queues, functions, topics, state machines, event buses. */
  async candidates(where: RegionParams): Promise<Candidate[]> {
    const [queues, functions, topics, machines, buses] = await Promise.all([
      sqs.listQueues(where),
      lambda.listFunctions(where),
      sns.listTopics(where),
      stepFunctions.listStateMachines(where),
      eventBridge.listEventBuses(where),
    ])
    const queueArns = await Promise.all(
      queues.map(async (q) => ({
        kind: "sqs" as const,
        name: q.name,
        arn: (await sqs.attributes(where, q.url)).QueueArn ?? "",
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
  async runNow(where: RegionParams, s: Schedule, target: TargetKind): Promise<string> {
    const input = s.target.input || "{}"
    switch (target.kind) {
      case "sqs": {
        const url = await sqs.queueUrl(where, target.name)
        await sqs.sendMessage(where, url, { body: input, groupId: s.target.sqsGroupId })
        return `Sent the input to queue ${target.name}`
      }
      case "lambda":
        await lambda.invokeAsync(where, target.name, input)
        return `Invoked function ${target.name} with the input`
      case "sns":
        await sns.publish(where, s.target.arn, {
          body: input,
          attributes: [],
          perProtocol: false,
        })
        return `Published the input to topic ${target.name}`
      case "stepfunctions":
        await stepFunctions.startExecution(where, s.target.arn, input, undefined)
        return `Started an execution of ${target.name}`
      case "eventbridge":
        await eventBridge.putEvent(where, s.target.arn, {
          source: s.target.eventSource ?? "emulator-ui.scheduler",
          detailType: s.target.eventDetailType ?? "Scheduled Event",
          detail: input,
        })
        return `Put an event on bus ${target.name}`
      default:
        throw new Error(
          "Run now calls queues, functions, topics, state machines and event buses only.",
        )
    }
  },
}
