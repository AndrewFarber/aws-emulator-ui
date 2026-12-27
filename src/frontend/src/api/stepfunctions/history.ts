// An execution's history events read as steps: each state it entered, with
// its input, output, attempts, errors, and a task token it waits on. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.
//
// Events are paired by state name, and a Task's events by their resource
// (dynamodb:getItem), matched against the definition: this release numbers
// previousEventId one after another rather than by cause, as AWS does.

import type { Jsonified, SFN } from "../sdk"
import { taskResources } from "./definition.ts"

export type HistoryEvent = Jsonified<SFN.HistoryEvent>

/** How a step went. Caught: it failed, and a Catch moved on. */
export type StepStatus = "running" | "succeeded" | "caught" | "failed" | "aborted"

export type StepError = { error: string; cause: string }

export type Step = {
  /** The ID of the event that entered it. */
  id: number
  name: string
  /** Task, Pass, Choice, … */
  type: string
  status: StepStatus
  /** Times as ISO 8601. */
  enteredAt?: string
  exitedAt?: string
  input?: string
  output?: string
  /** How many times a Task was scheduled: 1, plus one for each retry. */
  attempts: number
  errors: StepError[]
  /** A Task waiting for a callback: the token its parameters passed on, if found. */
  waitingToken?: string
  /** Whether it waits for a callback at all (.waitForTaskToken), token found or not. */
  waiting: boolean
}

const enteredOrExited = /^(\w+)State(Entered|Exited)$/

/** The task events, by the member holding their details. */
const taskDetails = {
  TaskScheduled: "taskScheduledEventDetails",
  TaskStarted: "taskStartedEventDetails",
  TaskSubmitted: "taskSubmittedEventDetails",
  TaskSucceeded: "taskSucceededEventDetails",
  TaskFailed: "taskFailedEventDetails",
  TaskTimedOut: "taskTimedOutEventDetails",
  TaskStartFailed: "taskStartFailedEventDetails",
  TaskSubmitFailed: "taskSubmitFailedEventDetails",
} as const

type TaskDetails = {
  resourceType?: string
  resource?: string
  parameters?: string
  error?: string
  cause?: string
}

type Open = Step & { failedLast: boolean; resource?: string }

/** An execution's steps in the order they were entered. */
export function executionSteps(events: HistoryEvent[], definition: string): Step[] {
  const resources = taskResources(definition)
  const steps: Open[] = []
  const open = () => steps.filter((s) => s.exitedAt === undefined && s.status === "running")

  for (const event of events) {
    const type = event.type ?? ""
    const match = enteredOrExited.exec(type)
    if (match) {
      const [, stateType, phase] = match
      if (phase === "Entered") {
        const d = event.stateEnteredEventDetails
        const name = d?.name ?? ""
        steps.push({
          id: event.id ?? 0,
          name,
          type: stateType,
          status: "running",
          enteredAt: event.timestamp,
          input: d?.input,
          attempts: 0,
          errors: [],
          waiting: false,
          failedLast: false,
          resource: resources.get(name),
        })
      } else {
        const d = event.stateExitedEventDetails
        const step = open().find((s) => s.name === d?.name)
        if (step) {
          step.exitedAt = event.timestamp
          step.output = d?.output
          step.status = step.failedLast ? "caught" : "succeeded"
          step.waiting = false
          step.waitingToken = undefined
        }
      }
      continue
    }

    if (type in taskDetails) {
      const member = taskDetails[type as keyof typeof taskDetails]
      const d = (event as Record<string, unknown>)[member] as TaskDetails | undefined
      const step = taskStep(open(), d)
      if (!step) continue
      if (type === "TaskScheduled") {
        step.attempts += 1
        if (d?.resource?.endsWith(".waitForTaskToken")) {
          step.waiting = true
          step.waitingToken = d.parameters ? tokenIn(d.parameters) : undefined
        }
      } else if (type === "TaskSucceeded") {
        step.failedLast = false
        step.waiting = false
        step.waitingToken = undefined
      } else if (type !== "TaskStarted" && type !== "TaskSubmitted") {
        step.failedLast = true
        step.waiting = false
        step.waitingToken = undefined
        step.errors.push({ error: d?.error ?? type, cause: d?.cause ?? "" })
      }
      continue
    }

    // The execution's end settles every step still open.
    if (type === "ExecutionFailed" || type === "ExecutionTimedOut" || type === "ExecutionAborted") {
      for (const step of open()) {
        step.status = type === "ExecutionAborted" ? "aborted" : "failed"
        step.waiting = false
        step.waitingToken = undefined
      }
    }
  }
  return steps.map(({ failedLast: _f, resource: _r, ...step }) => step)
}

/**
 * The open Task step a task event belongs to: the one whose resource ends
 * with the event's (sqs:sendMessage), else the last Task entered.
 */
function taskStep(open: Open[], d: TaskDetails | undefined): Open | undefined {
  const tasks = open.filter((s) => s.type === "Task")
  const key = d?.resourceType && d.resource ? `${d.resourceType}:${d.resource}` : undefined
  const named = key ? tasks.find((s) => s.resource?.endsWith(key)) : undefined
  return named ?? tasks.find((s) => s.resource === d?.resource) ?? tasks.at(-1)
}

/** The first value under a key with "token" in its name, in a task's parameters. */
export function tokenIn(parameters: string): string | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(parameters)
  } catch {
    return undefined
  }
  const search = (value: unknown): string | undefined => {
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = search(item)
        if (found) return found
      }
      return undefined
    }
    if (typeof value !== "object" || value === null) return undefined
    for (const [key, inner] of Object.entries(value)) {
      if (/token/i.test(key) && typeof inner === "string" && inner.length > 20) return inner
      const found = search(inner)
      if (found) return found
    }
    return undefined
  }
  return search(parsed)
}

/** The milliseconds between two ISO 8601 times, or undefined without both. */
export function millisBetween(from: string | undefined, to: string | undefined) {
  if (!from || !to) return undefined
  return new Date(to).getTime() - new Date(from).getTime()
}

/** A duration for people: 850 ms, 3.2 s, 4 min 05 s. */
export function durationLabel(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.round((ms % 60_000) / 1000)
  return `${minutes} min ${String(seconds).padStart(2, "0")} s`
}

/** JSON indented for reading; as it came when it isn't JSON. */
export function prettyJson(text: string | undefined): string {
  if (text === undefined) return ""
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}
