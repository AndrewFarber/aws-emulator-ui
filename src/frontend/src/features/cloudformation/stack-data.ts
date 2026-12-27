// A stack's events and resources as the stack page reads them: the CDK's
// construct path of each stack resource, a filter over them, and the first
// failure of the latest operation, the likely cause of a rollback. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

import type { StackEvent, StackResource } from "../../api/cloudformation/client.ts"

/**
 * Each logical ID's construct path (its `aws:cdk:path` metadata), from a JSON
 * template; a YAML or broken template gives none. The CDK writes JSON.
 */
export function constructPaths(body: string): Record<string, string> {
  let parsed: { Resources?: Record<string, { Metadata?: Record<string, unknown> }> }
  try {
    parsed = JSON.parse(body) as typeof parsed
  } catch {
    return {}
  }
  const paths: Record<string, string> = {}
  for (const [logicalId, resource] of Object.entries(parsed.Resources ?? {})) {
    const path = resource?.Metadata?.["aws:cdk:path"]
    if (typeof path === "string") paths[logicalId] = path
  }
  return paths
}

/** Whether a stack resource matches a filter: its logical ID, construct path, type or physical ID. */
export function resourceMatches(
  resource: StackResource,
  path: string | undefined,
  filter: string,
): boolean {
  const text = filter.trim().toLowerCase()
  if (text === "") return true
  const fields = [resource.logicalId, path ?? "", resource.type, resource.physicalId]
  return fields.some((field) => field.toLowerCase().includes(text))
}

/** Whether a status is a failure: CREATE_FAILED, UPDATE_FAILED, DELETE_FAILED and so on. */
export function isFailure(status: string): boolean {
  return status.endsWith("_FAILED")
}

/**
 * The first failure of the latest operation (events are newest first; an
 * operation is one client request token), which is what usually caused the
 * rest. Undefined when that operation failed nowhere.
 */
export function firstFailure(events: StackEvent[]): StackEvent | undefined {
  const latest = events[0]?.operation
  const ofLatest = latest === undefined ? events : events.filter((e) => e.operation === latest)
  const failures = ofLatest.filter((e) => isFailure(e.status))
  return failures[failures.length - 1]
}
