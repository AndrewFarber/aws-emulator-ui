// A secret's rotation: how the page describes it, the form that sets it up,
// and how long the page waits on one. Plain functions, no React, so
// `just test-web` tests them.

import type { RotationSetup, SecretRotation } from "@/api/secretsmanager/client"

/** A rotation's schedule in words: "Every 30 days", "rate(4 hours)", or undefined. */
export function rotationSchedule(rotation: SecretRotation): string | undefined {
  const every =
    rotation.afterDays !== undefined
      ? `Every ${rotation.afterDays} ${rotation.afterDays === 1 ? "day" : "days"}`
      : rotation.schedule
  if (every === undefined) return undefined
  return rotation.duration ? `${every}, within ${rotation.duration}` : every
}

/**
 * A Lambda function's name from its ARN (arn:aws:lambda:…:function:name, with
 * or without a version or alias after it), or undefined for anything else.
 */
export function lambdaFunctionName(arn: string): string | undefined {
  const parts = arn.split(":")
  if (parts[0] !== "arn" || parts[2] !== "lambda" || parts[5] !== "function") return undefined
  return parts[6] || undefined
}

/** The rotation form as typed: days or an expression, and an optional window. */
export type RotationForm = {
  lambdaArn: string
  /** "days" for AutomaticallyAfterDays, "expression" for rate() or cron(). */
  scheduleKind: "days" | "expression"
  days: string
  expression: string
  duration: string
  rotateImmediately: boolean
}

/** The form for a secret's rotation, starting from how it rotates now. */
export function rotationForm(rotation: SecretRotation): RotationForm {
  return {
    lambdaArn: rotation.lambdaArn ?? "",
    scheduleKind: rotation.schedule ? "expression" : "days",
    days: String(rotation.afterDays ?? 30),
    expression: rotation.schedule ?? "",
    duration: rotation.duration ?? "",
    rotateImmediately: true,
  }
}

/** Why the form can't be saved, or undefined when it can. */
export function rotationFormProblem(form: RotationForm): string | undefined {
  if (form.lambdaArn === "") return "Pick the function that rotates the secret."
  if (form.scheduleKind === "days") {
    const days = Number(form.days)
    if (!Number.isInteger(days) || days < 1 || days > 1000) return "Rotate every 1 to 1000 days."
  } else if (!/^(rate|cron)\(.+\)$/.test(form.expression.trim())) {
    return "Enter a rate() or cron() expression, such as rate(4 hours)."
  }
  return undefined
}

/** What RotateSecret takes from a valid form. */
export function rotationSetup(form: RotationForm): RotationSetup {
  const duration = form.duration.trim()
  return {
    lambdaArn: form.lambdaArn,
    ...(form.scheduleKind === "days"
      ? { afterDays: Number(form.days) }
      : { schedule: form.expression.trim() }),
    ...(duration ? { duration } : {}),
    rotateImmediately: form.rotateImmediately,
  }
}

/** How long a page polls a running rotation before it says it hasn't finished. */
export const rotationWaitMs = 60_000

/**
 * Whether to keep polling a rotation that started at pendingSince (ms), and
 * whether it has run past the wait. Nothing pending, no polling.
 */
export function rotationPolling(
  pendingSince: number | undefined,
  now: number,
): { poll: boolean; timedOut: boolean } {
  if (pendingSince === undefined) return { poll: false, timedOut: false }
  const timedOut = now - pendingSince >= rotationWaitMs
  return { poll: !timedOut, timedOut }
}
