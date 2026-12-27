// A failed call in words, as every console shows one. Plain functions, no
// React, so `just test-frontend` tests them under plain Node.

/** What an engine error carries besides its message (EngineError's members). */
type FailureDetails = { message: string; kind?: string; code?: string }

/** An error's message, kind and code; anything that isn't an Error is its text. */
function detailsOf(error: unknown): FailureDetails {
  if (!(error instanceof Error)) return { message: String(error) }
  const { kind, code } = error as Error & { kind?: string; code?: string }
  return { message: error.message, kind, code }
}

/**
 * A failed call's explanation: the instance's message, its error code when the
 * message doesn't already say it, and a note when the instance doesn't
 * implement the operation (a 501), so that reads the same in every console.
 */
export function failureText(error: unknown): string {
  const { message, kind, code } = detailsOf(error)
  const parts = [message]
  if (code && !message.includes(code)) parts.push(`(${code})`)
  if (kind === "unsupported") parts.push("The instance doesn't implement this operation.")
  return parts.join(" ")
}
