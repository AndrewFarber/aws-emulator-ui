// Secrets Manager: what a change to a secret's tags or staging labels calls for.
// Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { SecretTag, SecretVersion, StageMove } from "./client"

/** The label Secrets Manager reads by default: the current value. */
export const currentStage = "AWSCURRENT"

/** The label rotation puts on the version it is making. */
export const pendingStage = "AWSPENDING"

/**
 * The calls that turn the saved tags into the edited ones: the keys to remove
 * (UntagResource), and the tags to add or change (TagResource). Keys are trimmed.
 */
export function tagChanges(
  saved: SecretTag[],
  edited: SecretTag[],
): { put: SecretTag[]; remove: string[] } {
  const wanted = new Map(edited.map((t) => [t.key.trim(), t.value]))
  const had = new Map(saved.map((t) => [t.key, t.value]))
  const remove = saved.map((t) => t.key).filter((key) => !wanted.has(key))
  const put = [...wanted]
    .filter(([key, value]) => had.get(key) !== value)
    .map(([key, value]) => ({ key, value }))
  return { put, remove }
}

/** The version that has a label now, if one has it. */
export function versionWithStage(versions: SecretVersion[], stage: string): string | undefined {
  return versions.find((v) => v.stages.includes(stage))?.id
}

/**
 * Puts a label on a version, taking it off the version that has it (AWS
 * refuses the move otherwise, since a label is on one version at most).
 * Making a version current is this move with AWSCURRENT.
 */
export function moveStageTo(versions: SecretVersion[], stage: string, to: string): StageMove {
  const from = versionWithStage(versions, stage)
  return from === undefined ? { stage, to } : { stage, to, from }
}

/** Takes a label off a version. */
export function removeStage(stage: string, from: string): StageMove {
  return { stage, from }
}

/** Why a label can't go on a version, or undefined when it can. */
export function stageProblem(version: SecretVersion, stage: string): string | undefined {
  const trimmed = stage.trim()
  if (trimmed === "") return "Enter a label."
  if (trimmed === currentStage) return "AWSCURRENT moves with Make current."
  if (trimmed.length > 256) return "A label is at most 256 characters."
  if (version.stages.includes(trimmed)) return `This version already has ${trimmed}.`
  if (version.stages.length >= 20) return "A version has at most 20 labels."
  return undefined
}

/**
 * Whether rotation is making a version: one has AWSPENDING and isn't current.
 * A version that has both is one whose rotation has finished.
 */
export function rotationPending(versions: SecretVersion[]): boolean {
  return versions.some((v) => v.stages.includes(pendingStage) && !v.stages.includes(currentStage))
}
