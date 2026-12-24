// The inbox: per instance, the messages capture (capture.ts) took from the
// emulator, and the loop that keeps capture up. On a managed instance capture
// is always on; on an external one only when the person switches it on there
// (ontology rule 15). It follows each user pool's region: every region with a
// pool gets its own setup. Messages are kept only while the app runs.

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
  forwarderExists,
  hasUserPools,
  isMissing,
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
  /** The regions capture looks for user pools in (the engine: every region the app offers). */
  regions: readonly string[]
  /** Calls to the instance in one region (rule 16). */
  callIn(region: string): CallInstance
  /** The members of the instance's release's UpdateUserPool input. */
  updateMembers(): Promise<string[]>
}

export interface InboxOptions {
  /** How long the loop waits between looks at the queue (default: 2 s). */
  tickMs?: number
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
  /** How each set-up region's pools stand, by region. */
  private readonly poolsByRegion = new Map<string, PoolCapture[]>()
  private ticks = 0
  /** Ticks that failed in a row, which lengthen the wait before the next. */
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
   * One look at the instance. Every poolTicks ticks it looks for user pools in
   * each region not set up yet, sets capture up where it finds one, and points
   * each set-up region's pools at its forwarder; every tick it reads each
   * set-up region's queue. Each region fails apart from the others: a region
   * that fails mustn't keep codes from another waiting.
   */
  private async tick(): Promise<void> {
    const errors: unknown[] = []
    if (this.ticks % poolTicks === 0) {
      await this.setUpNewRegions(errors)
      await this.capturePools(errors)
    }
    this.ticks += 1
    // A stopped loop takes nothing more off a queue: a new loop may read it.
    if (this.stopped) {
      return
    }
    await this.receive(errors)
    if (this.stopped) {
      return
    }
    this.pools = [...this.poolsByRegion.values()].flat()
    if (errors.length > 0) {
      this.fail(errors)
      return
    }
    // Nothing to capture until a user pool exists, so nothing is set up either.
    this.state = this.setups.size > 0 ? "on" : "waiting"
    this.error = undefined
    this.failures = 0
  }

  /** Sets capture up in each region not set up yet that has a user pool. */
  private async setUpNewRegions(errors: unknown[]): Promise<void> {
    for (const region of this.instance.regions) {
      if (this.stopped) {
        return
      }
      if (this.setups.has(region)) {
        continue
      }
      const call = this.instance.callIn(region)
      try {
        if (await hasUserPools(call)) {
          this.setups.set(region, await setUpCapture(call, region, () => this.stopped))
        }
      } catch (error) {
        errors.push(inRegion(region, error))
      }
    }
  }

  /**
   * Points each set-up region's pools at its forwarder. A pool scan that fails
   * keeps the region's setup: a pool isn't part of it.
   */
  private async capturePools(errors: unknown[]): Promise<void> {
    if (this.setups.size === 0 || this.stopped) {
      return
    }
    let members: string[]
    try {
      members = await this.instance.updateMembers()
    } catch (error) {
      errors.push(error)
      return
    }
    for (const [region, setup] of this.setups) {
      if (this.stopped) {
        return
      }
      try {
        const call = this.instance.callIn(region)
        this.poolsByRegion.set(region, await capturePools(call, region, setup, members))
      } catch (error) {
        errors.push(inRegion(region, error))
      }
    }
  }

  /**
   * Reads each set-up region's queue. A region whose setup is partly gone (the
   * instance restarted, or someone deleted it) is set up again on the next
   * look; any other failure retries as is.
   */
  private async receive(errors: unknown[]): Promise<void> {
    for (const [region, setup] of this.setups) {
      if (this.stopped) {
        return
      }
      try {
        this.keep(await receiveMessages(this.instance.callIn(region), region, setup))
      } catch (error) {
        errors.push(inRegion(region, error))
        if (isMissing(error)) {
          this.setups.delete(region)
          this.poolsByRegion.delete(region)
          // The next tick looks for pools, and so sets the region up again.
          this.ticks = 0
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

  private fail(errors: unknown[]): void {
    this.state = "failed"
    this.error = errors.map(errorText).join("; ")
    this.failures += 1
  }
}

/** An error, with the region it happened in in front of its message. */
function inRegion(region: string, error: unknown): EngineError {
  if (error instanceof EngineError) {
    return new EngineError(error.kind, `${region}: ${error.message}`, error.code)
  }
  return new EngineError("instance", `${region}: ${errorText(error)}`)
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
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
    for (const region of instance.regions) {
      const call = instance.callIn(region)
      if (members !== undefined) {
        try {
          const notReleased = await releasePools(call, members)
          leftovers.push(...notReleased.map((pool) => `pool ${region} ${pool}`))
        } catch (error) {
          leftovers.push(`the pools in ${region}: ${errorText(error)}`)
        }
      }
      try {
        await tearDownRegion(call, region)
      } catch (error) {
        leftovers.push(`the setup in ${region}: ${errorText(error)}`)
      }
    }
    // The role last: every region's forwarder used it. IAM is global, so any region's calls reach it.
    const [anyRegion] = instance.regions
    if (anyRegion !== undefined) {
      try {
        await tearDownRole(instance.callIn(anyRegion))
      } catch (error) {
        leftovers.push(`the role: ${errorText(error)}`)
      }
    }
    if (leftovers.length > 0) {
      const message = `switching capture off didn't finish; switch it off again to retry. Not removed from ${leftovers.join("; ")}`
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
    const leftover = this.leftovers.get(id)
    if (leftover) {
      const failed: CaptureStatus = { ...offStatus(ownership), state: "failed", error: leftover }
      return { capture: failed, messages: [] }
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
