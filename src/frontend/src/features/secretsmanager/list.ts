// The Secrets page's list: which secrets a search shows, and what deleting the
// picked ones calls for. Plain functions, no React, so `just test-web` tests them.

import type { Secret, SecretDeletion } from "@/api/secretsmanager/client"

/** The words of a search, lower case: anything but a letter or a digit separates them. */
export function searchWords(search: string): string[] {
  return search
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "")
}

/**
 * Whether a secret matches a search, as AWS's console searches: every word
 * appears in its name, description, a tag's key or a tag's value, ignoring
 * case and punctuation. "dev db" finds app/dev/db. An empty search matches all.
 */
export function secretMatches(secret: Secret, search: string): boolean {
  const haystack = [
    secret.name,
    secret.description ?? "",
    ...secret.tags.flatMap((t) => [t.key, t.value]),
  ]
    .join(" ")
    .toLowerCase()
  return searchWords(search).every((word) => haystack.includes(word))
}

/** The secrets the list shows: those matching the search, without scheduled ones if hidden. */
export function shownSecrets(
  secrets: Secret[],
  search: string,
  showScheduled: boolean,
): Secret[] {
  return secrets.filter(
    (s) => (showScheduled || s.deleted === undefined) && secretMatches(s, search),
  )
}

/** A secret to delete, and whether it's already scheduled for deletion. */
export type SecretToDelete = { name: string; scheduled: boolean }

/** The recovery window Secrets Manager allows, in days. */
export const shortestWindow = 7
export const longestWindow = 30

/** Why a recovery window can't be used, or undefined when it can. */
export function recoveryWindowProblem(days: string): string | undefined {
  const value = Number(days)
  const valid = Number.isInteger(value) && value >= shortestWindow && value <= longestWindow
  return valid ? undefined : `The recovery window is ${shortestWindow} to ${longestWindow} days.`
}

/**
 * The deletions to make. Deleting now deletes every secret. A recovery window
 * schedules those not yet scheduled, and leaves the scheduled ones as they are
 * (skipped): AWS gives them no new window, and only Delete now removes them.
 */
export function deletionPlan(
  secrets: SecretToDelete[],
  deletion: SecretDeletion,
): { deletions: { name: string; deletion: SecretDeletion }[]; skipped: string[] } {
  if ("force" in deletion) {
    return { deletions: secrets.map((s) => ({ name: s.name, deletion })), skipped: [] }
  }
  return {
    deletions: secrets.filter((s) => !s.scheduled).map((s) => ({ name: s.name, deletion })),
    skipped: secrets.filter((s) => s.scheduled).map((s) => s.name),
  }
}

/** One deletion's result: its secret, and why it failed if it did. */
export type DeletionResult = { name: string; error?: string }

/**
 * What went wrong across several deletions, as one message, or undefined when
 * none failed: how many were deleted, then each failure with its reason.
 */
export function deletionFailures(results: DeletionResult[]): string | undefined {
  const failed = results.filter((r) => r.error !== undefined)
  if (failed.length === 0) return undefined
  const done = results.length - failed.length
  const reasons = failed.map((r) => `${r.name}: ${r.error}`)
  return [`${done} of ${results.length} deleted.`, ...reasons].join("\n")
}
