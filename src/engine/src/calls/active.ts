// Active services (ontology rule 14): the services with a successful write
// call in the instance's CloudTrail event history. Nothing here lists what a
// service holds; the history alone decides.

import type { EventSources } from "../catalog/store.ts"
import type { ActiveService, InstanceID, ServiceID } from "../protocol.ts"
import type { Caller } from "./caller.ts"
import { homeRegions } from "./regions.ts"

/** One event of the history, as LookupEvents returns it (timestamps as ISO strings). */
export interface HistoryEvent {
  EventName?: string
  EventSource?: string
  EventTime?: string
  /** The whole record, as JSON: a failed call's has an errorCode. */
  CloudTrailEvent?: string
}

/** The most events LookupEvents returns in one page. */
const pageSize = 50

/**
 * Every write event of the instance's history in one region: LookupEvents with
 * ReadOnly false, every page. A page token the history already gave stops the
 * reading, so an instance that repeats one can't keep it going forever.
 */
export async function writeEvents(
  caller: Pick<Caller, "call">,
  instance: InstanceID,
  region: string,
): Promise<HistoryEvent[]> {
  const events: HistoryEvent[] = []
  const seenTokens = new Set<string>()
  let token: string | undefined
  do {
    const { output } = await caller.call({
      instance,
      region,
      service: "cloudtrail",
      operation: "LookupEvents",
      input: {
        LookupAttributes: [{ AttributeKey: "ReadOnly", AttributeValue: "false" }],
        MaxResults: pageSize,
        NextToken: token,
      },
    })
    const page = output as { Events?: HistoryEvent[]; NextToken?: string }
    events.push(...(page.Events ?? []))
    if (token !== undefined) {
      seenTokens.add(token)
    }
    token = page.NextToken
  } while (token !== undefined && !seenTokens.has(token))
  return events
}

/**
 * Whether an event shows a successful call: its record says no errorCode. An
 * event without a readable record shows nothing, so it doesn't count.
 */
export function succeeded(event: HistoryEvent): boolean {
  if (event.CloudTrailEvent === undefined) {
    return false
  }
  try {
    const record = JSON.parse(event.CloudTrailEvent) as { errorCode?: string }
    return record.errorCode === undefined
  } catch {
    return false
  }
}

/**
 * The services an event names: those whose models name its event source. When
 * several share the source, those whose model has the event's operation;
 * when every one of them, or none, has it, all of them.
 */
export function servicesOf(event: HistoryEvent, sources: EventSources): ServiceID[] {
  const named = sources.get(event.EventSource ?? "") ?? []
  const withOperation = named.filter((s) => s.operations.has(event.EventName ?? ""))
  const chosen = withOperation.length > 0 ? withOperation : named
  return chosen.map((s) => s.service)
}

/**
 * The write events of the instance in region: the region's own history for
 * every service but the global ones, whose events CloudTrail records in their
 * home region (rule 16), so theirs come from there, and only from there.
 */
export async function regionWriteEvents(
  caller: Pick<Caller, "call">,
  instance: InstanceID,
  region: string,
  sources: EventSources,
): Promise<HistoryEvent[]> {
  const isGlobal = (event: HistoryEvent) =>
    servicesOf(event, sources).some((service) => homeRegions[service] !== undefined)
  const ownEvents = await writeEvents(caller, instance, region)
  const events = ownEvents.filter((event) => !isGlobal(event))
  const homes = [...new Set(Object.values(homeRegions))].sort()
  for (const home of homes) {
    // In a home region, its own history has its global services' events already.
    const homeEvents = home === region ? ownEvents : await writeEvents(caller, instance, home)
    const global = homeEvents.filter((event) =>
      servicesOf(event, sources).some((service) => homeRegions[service] === home),
    )
    events.push(...global)
  }
  return events
}

/** The active services among events, newest last call first. */
export function activeServices(events: HistoryEvent[], sources: EventSources): ActiveService[] {
  const byService = new Map<ServiceID, ActiveService>()
  for (const event of events) {
    if (!succeeded(event)) {
      continue
    }
    const time = event.EventTime ?? ""
    for (const service of servicesOf(event, sources)) {
      const active = byService.get(service) ?? { service, calls: 0, lastCall: time }
      active.calls += 1
      if (time > active.lastCall) {
        active.lastCall = time
      }
      byService.set(service, active)
    }
  }
  return [...byService.values()].sort((a, b) => b.lastCall.localeCompare(a.lastCall))
}
