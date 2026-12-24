// Each instance's region (ontology rule 16): the one the person chose for it,
// remembered by instance in the renderer's localStorage, else the region its
// run folder names. Plain functions, so they're tested without React.

import { type InstanceStatus, type RegionParams, regionFor, regions } from "../api/types.ts"

/** Where the chosen regions are remembered between runs of the app: instance ID to region. */
export const regionsStorageKey = "aws-emulator-ui.regions"

/** The region an instance's run folder names when it names none (as AWS's tools assume). */
const fallbackRegion = "us-east-1"

/** The regions chosen so far, from what storage kept; anything unreadable counts as none. */
export function parseChosenRegions(text: string | null): Record<string, string> {
  if (text === null) {
    return {}
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {}
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {}
  }
  const chosen: Record<string, string> = {}
  for (const [instance, region] of Object.entries(parsed)) {
    if (typeof region === "string" && regions.includes(region)) {
      chosen[instance] = region
    }
  }
  return chosen
}

/** The region an instance's run folder names, or us-east-1 when it names none. */
export function defaultRegion(instance: InstanceStatus): string {
  return instance.region ?? fallbackRegion
}

/** The region the app calls an instance in: the one chosen for it, else its default. */
export function regionOf(instance: InstanceStatus, chosen: Record<string, string>): string {
  return chosen[instance.id] ?? defaultRegion(instance)
}

/**
 * How the app names an instance in a region, in its copy: "9297 (eu-west-1)".
 * Given a service, the region its calls go to: a global service's home region.
 */
export function whereText(where: RegionParams, service?: string): string {
  const region = service === undefined ? where.region : regionFor(service, where.region)
  return `${where.instance} (${region})`
}

/**
 * The regions offered for an instance: AWS's commercial regions, and its
 * run folder's region if that isn't one of them.
 */
export function offeredRegions(instance: InstanceStatus): readonly string[] {
  const own = defaultRegion(instance)
  return regions.includes(own) ? regions : [...regions, own].sort()
}
