// Which behavior of a distribution serves a path, as CloudFront decides it,
// and the curl line that fetches the path from the instance. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

import { shellQuote } from "../../lib/shell.ts"

/**
 * Whether a path matches a behavior's path pattern: case-sensitive, "*" for
 * any characters (slashes too), "?" for one. A pattern without a leading "/"
 * matches as if it had one.
 */
export function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.startsWith("/") ? pattern : `/${pattern}`
  const regex = anchored
    .split("")
    .map((c) => (c === "*" ? ".*" : c === "?" ? "." : c.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
    .join("")
  return new RegExp(`^${regex}$`).test(path)
}

/**
 * The behavior that serves a path: the first whose pattern matches, in the
 * distribution's order, or the default behavior (undefined) when none does.
 */
export function behaviorFor(patterns: string[], path: string): number | undefined {
  const index = patterns.findIndex((pattern) => patternMatches(pattern, path))
  return index < 0 ? undefined : index
}

/** A path as a person typed it, starting with "/". */
export function normalizedPath(typed: string): string {
  const trimmed = typed.trim()
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`
}

/** The curl line that fetches a path from the instance, trusting its CA when its file is known. */
export function curlLine(baseUrl: string, path: string, caBundle?: string): string {
  const trust = caBundle ? `--cacert ${shellQuote(caBundle)}` : "-k"
  return `curl -i ${trust} ${shellQuote(`${baseUrl}${path}`)}`
}
