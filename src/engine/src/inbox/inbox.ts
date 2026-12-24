// The inbox: per instance, the messages capture (capture.ts) took from the
// emulator, and the loop that keeps capture up. On a managed instance capture
// is always on; on an external one only when the person switches it on there
// (ontology rule 15). It follows each user pool's region: every region with a
// pool gets its own setup. Messages are kept only while the app runs.

import { checkRegion, homeRegions } from "../calls/regions.ts"
import { EngineError } from "../errors.ts"
import type {
  CaptureState,
  CaptureStatus,
  InboxMessage,
  InboxResult,
  InstanceID,
  Ownership,
  PoolCapture,
} from "../protocol.ts"
import {
  type CallInstance,
  type CaptureSetup,
  capturePools,
  enabledRegions,
  forwarderExists,
  hasUserPools,
  isMissing,
  notEnabledPools,
  receiveMessages,
  releasePools,
  setUpCapture,
  tearDownRegion,
  tearDownRole,
} from "./capture.ts"

/** Every this many ticks, the loop points new pools at the forwarder. */
const poolTicks = 5
/** The longest the loop waits between tries while capture keeps failing. */
const maxBackoffMs = 30_000
/** The most messages kept per instance; the oldest go first. */
const maxMessages = 500

/** What the inbox needs from the engine for one instance. */
export interface InboxInstance {
  ownership: Ownership
  /** The regions capture looks for user pools in (the engine: every region the app offers, and the run folder's). */
  regions: readonly string[]
  /**
   * Of those, the ones the instance has enabled, where capture may set up
   * (rule 15). Asked again on every pool scan and every switch off: the
   * person may enable one.
   */
  enabledRegions(): Promise<readonly string[]>
  /** Calls to the instance in one region (rule 16). */
  callIn(region: string): CallInstance
  /** The members of the instance's release's UpdateUserPool input. */
  updateMembers(): Promise<string[]>
}

export interface InboxOptions {
  /** How long the loop waits between looks at the queue (default: 2 s). */
  tickMs?: number
}

/** A region whose last try failed: why, how many times in a row, and the tick it's tried again on. */
interface RegionFailure {
  error: unknown
  failures: number
  retryTick: number
}

/** One instance's capture: its loop, its state and its messages. */
class InstanceCapture {
  private readonly instance: InboxInstance
  private readonly tickMs: number
  state: CaptureState = "starting"
  error?: string
  pools: PoolCapture[] = []
  /** Newest first. */
  messages: InboxMessage[] = []
  /** What capture set up, by region: each region with a user pool has its own (rule 15). */
  private readonly setups = new Map<string, CaptureSetup>()
  /** How each set-up region's pools stand, by region, and the pools of each region that isn't enabled. */
  private readonly poolsByRegion = new Map<string, PoolCapture[]>()
  /** The instance's enabled regions, as it last said; kept while a later look fails. */
  private enabled?: ReadonlySet<string>
  /** The last pool scan's failure that's no one region's, kept until the next scan looks again. */
  private general: unknown
  private ticks = 0
  /** Whether the next tick looks for pools whatever the tick: a region's setup went missing. */
  private scanNext = false
  /** The regions whose last try failed. Each backs off on its own, so the others keep their pace. */
  private readonly failing = new Map<string, RegionFailure>()
  /** Ticks in a row that failed in no one region (the release's model), which lengthen every wait. */
  private failures = 0
  private stopped = false
  private timer?: NodeJS.Timeout
  /** The tick in progress, so switching off can wait for it. */
  private running?: Promise<void>

  constructor(instance: InboxInstance, tickMs: number) {
    this.instance = instance
    this.tickMs = tickMs
  }

  start(): void {
    this.schedule(0)
  }

  status(): CaptureStatus {
    return {
      state: this.state,
      switchable: this.instance.ownership === "external",
      error: this.error,
      pools: this.pools,
    }
  }

  /** Stops the loop at once; no tick starts after this. */
  stop(): void {
    this.stopped = true
    clearTimeout(this.timer)
    this.state = "off"
  }

  /** Waits for the tick in progress, if any, to finish. */
  async settled(): Promise<void> {
    await this.running
  }

  private schedule(delay: number): void {
    if (this.stopped) {
      return
    }
    this.timer = setTimeout(() => {
      this.running = this.tick().finally(() => {
        this.running = undefined
        this.schedule(this.nextDelay())
      })
    }, delay)
    // The loop alone never keeps the process alive.
    this.timer.unref()
  }

  /** The tick interval, doubled for each failure in a row, up to maxBackoffMs. */
  private nextDelay(): number {
    return Math.min(this.tickMs * 2 ** this.failures, maxBackoffMs)
  }

  /**
   * One look at the instance. Every poolTicks ticks, and every tick until a
   * region is set up, it looks for user pools in each region not set up yet,
   * sets capture up where it finds one, and points each set-up region's pools
   * at its forwarder; every tick it reads each set-up region's queue. Each
   * region fails apart from the others: a region that fails mustn't keep
   * codes from another waiting.
   */
  private async tick(): Promise<void> {
    const tried = new Set<string>()
    const failed = new Map<string, unknown>()
    // A sign-up right after a fresh instance's first pool mustn't wait for the next scan.
    if (this.setups.size === 0 || this.scanNext || this.ticks % poolTicks === 0) {
      this.scanNext = false
      const scanFailure = await this.setUpNewRegions(tried, failed)
      const poolsFailure = await this.capturePools(tried, failed)
      this.general = scanFailure ?? poolsFailure
    }
    // A stopped loop takes nothing more off a queue: a new loop may read it.
    if (this.stopped) {
      return
    }
    await this.receive(tried, failed)
    this.ticks += 1
    if (this.stopped) {
      return
    }
    this.settle(tried, failed, this.general)
  }

  /** Whether a region is tried this tick: it isn't backing off, and hasn't failed already. */
  private ready(region: string, failed: Map<string, unknown>): boolean {
    const failure = this.failing.get(region)
    const due = failure === undefined || this.ticks >= failure.retryTick
    return due && !failed.has(region)
  }

  /**
   * Sets capture up in each enabled region not set up yet that has a user
   * pool, and lists the pools of every region that isn't enabled as not
   * captured. Returns the failure that's no one region's, if any: the enabled
   * regions were never known.
   */
  private async setUpNewRegions(
    tried: Set<string>,
    failed: Map<string, unknown>,
  ): Promise<unknown> {
    try {
      this.enabled = new Set(await this.instance.enabledRegions())
    } catch (error) {
      // A look that fails keeps the last answer, so set-up regions keep their pace.
      if (this.enabled === undefined) {
        return error
      }
    }
    const enabled = this.enabled
    for (const region of this.instance.regions) {
      if (this.stopped) {
        return undefined
      }
      if (this.setups.has(region) || !this.ready(region, failed)) {
        continue
      }
      tried.add(region)
      const call = this.instance.callIn(region)
      try {
        if (!enabled.has(region)) {
          this.poolsByRegion.set(region, await notEnabledPools(call, region))
          continue
        }
        // Enabled since its pools were listed: they're this region's setup's to list now.
        this.poolsByRegion.delete(region)
        if (await hasUserPools(call, region)) {
          this.setups.set(region, await setUpCapture(call, region, () => this.stopped))
        }
      } catch (error) {
        failed.set(region, error)
      }
    }
    return undefined
  }

  /**
   * Points each set-up region's pools at its forwarder. A pool scan that fails
   * keeps the region's setup: a pool isn't part of it. Returns the failure
   * that's no one region's, if any.
   */
  private async capturePools(tried: Set<string>, failed: Map<string, unknown>): Promise<unknown> {
    if (this.setups.size === 0 || this.stopped) {
      return undefined
    }
    let members: string[]
    try {
      members = await this.instance.updateMembers()
    } catch (error) {
      return error
    }
    for (const [region, setup] of this.setups) {
      if (this.stopped) {
        return undefined
      }
      if (!this.ready(region, failed)) {
        continue
      }
      tried.add(region)
      try {
        const call = this.instance.callIn(region)
        this.poolsByRegion.set(region, await capturePools(call, region, setup, members))
      } catch (error) {
        failed.set(region, error)
      }
    }
    return undefined
  }

  /**
   * Reads each set-up region's queue. A region whose setup is partly gone (the
   * instance restarted, or someone deleted it) is set up again on the next
   * tick; any other failure retries as is.
   */
  private async receive(tried: Set<string>, failed: Map<string, unknown>): Promise<void> {
    for (const [region, setup] of this.setups) {
      if (this.stopped) {
        return
      }
      if (!this.ready(region, failed)) {
        continue
      }
      tried.add(region)
      try {
        this.keep(await receiveMessages(this.instance.callIn(region), region, setup))
      } catch (error) {
        failed.set(region, error)
        if (isMissing(error)) {
          this.setups.delete(region)
          this.poolsByRegion.delete(region)
          this.scanNext = true
        }
      }
    }
  }

  /** Adds received messages, newest first, skipping any it holds already (SQS may hand one out twice). */
  private keep(received: InboxMessage[]): void {
    const held = new Set(this.messages.map((message) => message.id))
    const fresh = received.filter((message) => !held.has(message.id)).reverse()
    this.messages = [...fresh, ...this.messages].slice(0, maxMessages)
  }

  /**
   * Records how the tick went: each region tried backs off while it fails, or
   * stops backing off, and capture is on while any set-up region works.
   */
  private settle(tried: Set<string>, failed: Map<string, unknown>, general: unknown): void {
    for (const region of tried) {
      this.recordTry(region, failed.get(region))
    }
    this.failures = general === undefined ? 0 : this.failures + 1
    this.pools = [...this.poolsByRegion.values()].flat()
    const errors = this.errorTexts(general)
    const working = [...this.setups.keys()].some((region) => !this.failing.has(region))
    if (errors.length === 0) {
      // Nothing to capture until a user pool exists, so nothing is set up either.
      this.state = this.setups.size > 0 ? "on" : "waiting"
      this.error = undefined
      return
    }
    // A failure that's no one region's (the release's model) keeps every pool uncaptured.
    this.state = working && general === undefined ? "on" : "failed"
    this.error = errors.join("; ")
  }

  /** Clears a region's failure when its try worked; else waits twice as long before its next. */
  private recordTry(region: string, error: unknown): void {
    if (error === undefined) {
      this.failing.delete(region)
      return
    }
    const failures = (this.failing.get(region)?.failures ?? 0) + 1
    // A region whose setup went missing is set up again on the next tick.
    const wait = isMissing(error) ? 1 : Math.min(2 ** failures, maxBackoffMs / this.tickMs)
    // This tick is this.ticks - 1: ticks was counted already.
    this.failing.set(region, { error, failures, retryTick: this.ticks - 1 + wait })
  }

  /** Why capture fails: the failure that's no one region's, then each failing region's, regions with the same failure together. */
  private errorTexts(general: unknown): string[] {
    const regionsByText = new Map<string, string[]>()
    for (const [region, failure] of this.failing) {
      const text = errorText(failure.error)
      regionsByText.set(text, [...(regionsByText.get(text) ?? []), region])
    }
    const regional = [...regionsByText].map(([text, failing]) => `${failing.join(", ")}: ${text}`)
    return general === undefined ? regional : [errorText(general), ...regional]
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The regions capture looks for user pools in: those the app offers, and the
 * instance's run-folder region when the app doesn't offer it (an emulator
 * set up for a region outside the list still has its pools there).
 */
export function captureRegions(
  offered: readonly string[],
  runFolderRegion: string | undefined,
): readonly string[] {
  if (runFolderRegion === undefined || offered.includes(runFolderRegion)) {
    return offered
  }
  try {
    return [...offered, checkRegion(runFolderRegion)]
  } catch {
    return offered
  }
}

/**
 * Of these regions, the ones the instance has enabled (rule 15). A release
 * whose Account service can't say (no ListRegions, or a stub) has them all,
 * as before the emulator kept any disabled. Any other failure is thrown.
 */
export async function enabledAmong(
  regions: readonly string[],
  call: CallInstance,
): Promise<readonly string[]> {
  let enabled: Set<string>
  try {
    enabled = new Set(await enabledRegions(call))
  } catch (error) {
    if (cannotSay(error)) {
      return regions
    }
    throw error
  }
  return regions.filter((region) => enabled.has(region))
}

/** Whether the instance's release lacks the operation: unknown to its model, or not implemented (501). */
function cannotSay(error: unknown): boolean {
  if (!(error instanceof EngineError)) {
    return false
  }
  return error.kind === "notFound" || error.kind === "unsupported"
}

export class Inbox {
  private readonly captures = new Map<InstanceID, InstanceCapture>()
  /** External instances already looked at for capture left on by an earlier run of the app. */
  private readonly looked = new Set<InstanceID>()
  /** Why switching capture off didn't finish, by instance: what it left on the instance. */
  private readonly leftovers = new Map<InstanceID, string>()
  private readonly tickMs: number

  constructor(options: InboxOptions = {}) {
    this.tickMs = options.tickMs ?? 2_000
  }

  /**
   * Starts capture on an instance, replacing any capture it had. Synchronous,
   * so two starts at once can't leave two loops.
   */
  start(id: InstanceID, instance: InboxInstance): void {
    this.captures.get(id)?.stop()
    this.leftovers.delete(id)
    const capture = new InstanceCapture(instance, this.tickMs)
    this.captures.set(id, capture)
    capture.start()
  }

  /**
   * Resumes capture an earlier run of the app left on an external instance:
   * its forwarder is still there, so its pools still send to the queue. Looks
   * once per instance; a managed instance's capture starts with it.
   */
  async resume(id: InstanceID, instance: InboxInstance): Promise<void> {
    if (instance.ownership === "managed" || this.captures.has(id) || this.looked.has(id)) {
      return
    }
    this.looked.add(id)
    const leftOn = await forwarderInAnyRegion(instance)
    if (leftOn && !this.captures.has(id)) {
      this.start(id, instance)
    }
  }

  /**
   * Switches capture on an external instance on or off (rule 15). Off removes
   * it from every pool in every region and deletes what it created there,
   * found by name, even when this run of the app never set it up.
   */
  async capture(id: InstanceID, instance: InboxInstance, on: boolean): Promise<CaptureStatus> {
    if (instance.ownership === "managed") {
      throw new EngineError(
        "conflict",
        `instance ${id} is managed: capture is always on for instances AWS Emulator UI started`,
      )
    }
    if (on) {
      if (!this.captures.has(id)) {
        this.start(id, instance)
      }
      return this.status(id, instance.ownership)
    }
    const existing = this.captures.get(id)
    this.captures.delete(id)
    // The person switched it off: never resume it on its own, even if part of it is left.
    this.looked.add(id)
    existing?.stop()
    // A tick in progress could point a pool at the forwarder after it's released.
    await existing?.settled()
    // Every pool is released and the teardown always tried, whatever fails;
    // what's left is reported rather than shown as a clean off.
    const leftovers: string[] = []
    let members: string[] | undefined
    try {
      members = await instance.updateMembers()
    } catch (error) {
      leftovers.push(`the pools: ${errorText(error)}`)
    }
    // Not knowing which regions are enabled, it tries the teardown in every region.
    let enabled: ReadonlySet<string> | undefined
    try {
      enabled = new Set(await instance.enabledRegions())
    } catch (error) {
      leftovers.push(`the enabled regions: ${errorText(error)}`)
    }
    for (const region of instance.regions) {
      const call = instance.callIn(region)
      // Cognito answers in every region, enabled or not, so every pool is released.
      let released = 0
      if (members !== undefined) {
        try {
          const release = await releasePools(call, region, members)
          released = release.released
          leftovers.push(...release.failures.map((pool) => `pool ${region} ${pool}`))
        } catch (error) {
          leftovers.push(`the pools in ${region}: ${errorText(error)}`)
        }
      }
      if (enabled !== undefined && !enabled.has(region)) {
        // Its key, queue and forwarder can't be reached. A pool capture had set
        // shows capture was set up there before the region was disabled.
        if (released > 0) {
          leftovers.push(`the setup in ${region}: it isn't enabled on this instance; enable it`)
        }
        continue
      }
      try {
        await tearDownRegion(call, region)
      } catch (error) {
        leftovers.push(`the setup in ${region}: ${errorText(error)}`)
      }
    }
    // The role last: every region's forwarder used it. IAM is global: its home region reaches it.
    try {
      await tearDownRole(instance.callIn(homeRegions.iam))
    } catch (error) {
      leftovers.push(`the role: ${errorText(error)}`)
    }
    if (leftovers.length > 0) {
      const message = `switching capture off didn't finish; retry to remove the rest. Not removed from ${leftovers.join("; ")}`
      this.leftovers.set(id, message)
      throw new EngineError("instance", message)
    }
    this.leftovers.delete(id)
    return this.status(id, instance.ownership)
  }

  list(id: InstanceID, ownership: Ownership): InboxResult {
    const capture = this.captures.get(id)
    if (capture) {
      return { capture: capture.status(), messages: capture.messages }
    }
    // Capture is off, its loop stopped; the error says what switching it off left behind.
    const leftover = this.leftovers.get(id)
    if (leftover) {
      const unfinished: CaptureStatus = { ...offStatus(ownership), error: leftover }
      return { capture: unfinished, messages: [] }
    }
    return { capture: offStatus(ownership), messages: [] }
  }

  clear(id: InstanceID): void {
    const capture = this.captures.get(id)
    if (capture) {
      capture.messages = []
    }
  }

  /** Stops an instance's capture loop without changing the instance: it stopped or was forgotten. */
  forget(id: InstanceID): void {
    this.captures.get(id)?.stop()
    this.captures.delete(id)
    this.looked.delete(id)
    this.leftovers.delete(id)
  }

  /** Stops every loop at once; the instances keep what capture set up on them. */
  shutdown(): void {
    for (const capture of this.captures.values()) {
      capture.stop()
    }
    this.captures.clear()
  }

  private status(id: InstanceID, ownership: Ownership): CaptureStatus {
    const capture = this.captures.get(id)
    return capture ? capture.status() : offStatus(ownership)
  }
}

/** Whether capture's forwarder is in any of the instance's regions: an earlier run left it on. */
async function forwarderInAnyRegion(instance: InboxInstance): Promise<boolean> {
  for (const region of instance.regions) {
    const found = await forwarderExists(instance.callIn(region), region).catch(() => false)
    if (found) {
      return true
    }
  }
  return false
}

function offStatus(ownership: Ownership): CaptureStatus {
  return { state: "off", switchable: ownership === "external", pools: [] }
}
