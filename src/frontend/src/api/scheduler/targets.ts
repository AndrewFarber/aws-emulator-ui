// What a schedule's target is, from its ARN: a queue, a function, a topic, a
// state machine, an event bus, or a universal target (any service's action).
// Plain functions, no React, so `just test-frontend` tests them under plain Node.

export type TargetKind =
  | { kind: "sqs"; name: string }
  | { kind: "lambda"; name: string }
  | { kind: "sns"; name: string }
  | { kind: "stepfunctions"; name: string }
  | { kind: "eventbridge"; name: string }
  | { kind: "universal"; service: string; action: string }
  | { kind: "other"; service: string }

/** A target's kind and name, read from its ARN. */
export function targetKind(arn: string): TargetKind {
  const universal = /^arn:aws:scheduler:::aws-sdk:([^:]+):(.+)$/.exec(arn)
  if (universal) return { kind: "universal", service: universal[1], action: universal[2] }
  const [, , service = "", , , ...rest] = arn.split(":")
  const resource = rest.join(":")
  const last = (sep: string) => resource.slice(resource.lastIndexOf(sep) + 1)
  switch (service) {
    case "sqs":
      return { kind: "sqs", name: resource }
    case "lambda":
      return { kind: "lambda", name: resource.replace(/^function:/, "").split(":")[0] }
    case "sns":
      return { kind: "sns", name: resource }
    case "states":
      return { kind: "stepfunctions", name: last(":") }
    case "events":
      return { kind: "eventbridge", name: last("/") }
    default:
      return { kind: "other", service }
  }
}

/** A target in words, for a list: "queue jobs", "function cleanup", "sqs:sendMessage". */
export function targetLabel(t: TargetKind): string {
  switch (t.kind) {
    case "sqs":
      return `queue ${t.name}`
    case "lambda":
      return `function ${t.name}`
    case "sns":
      return `topic ${t.name}`
    case "stepfunctions":
      return `state machine ${t.name}`
    case "eventbridge":
      return `event bus ${t.name}`
    case "universal":
      return `${t.service}:${t.action}`
    case "other":
      return `a ${t.service} target`
  }
}

/** Whether Run now can call this target itself: the templated targets the console knows. */
export function runnable(t: TargetKind): boolean {
  return t.kind !== "universal" && t.kind !== "other"
}

/** The service principal a schedule's role must trust. */
export const schedulerPrincipal = "scheduler.amazonaws.com"
