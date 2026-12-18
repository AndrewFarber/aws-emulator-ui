// The last lines a managed instance wrote to stdout and stderr.

import type { LogLine } from "../protocol.ts"

/**
 * The longest line kept whole. Output that never ends a line (a progress bar
 * redrawn with \r, say) is cut into lines of this length instead of growing
 * without bound.
 */
const maxLineLength = 64 * 1024

/** Called with the lines each write added. */
export type LogListener = (lines: LogLine[]) => void

/** Keeps the last lines written to it, numbered from 0. */
export class LogBuffer {
  /** Unique to this buffer: sequence numbers only compare within one epoch. */
  readonly epoch: string
  private readonly maxLines: number
  private lines: LogLine[] = []
  private next = 0
  private partial = ""
  private readonly listeners = new Set<LogListener>()

  constructor(maxLines: number) {
    this.maxLines = maxLines
    this.epoch = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  }

  /** Splits text into lines; a trailing partial line waits for its newline. */
  write(text: string): void {
    this.partial += text
    const added: LogLine[] = []
    for (let line = this.cutLine(); line !== undefined; line = this.cutLine()) {
      added.push({ seq: this.next, text: line })
      this.next += 1
    }
    if (added.length === 0) {
      return
    }
    this.lines.push(...added)
    const over = this.lines.length - this.maxLines
    if (over > 0) {
      this.lines = this.lines.slice(over)
    }
    for (const listener of this.listeners) {
      listener(added)
    }
  }

  /** The kept lines after seq; -1 for all of them. */
  since(seq: number): LogLine[] {
    return this.lines.filter((line) => line.seq > seq)
  }

  /** Calls listener with every new batch of lines; returns a function that stops it. */
  listen(listener: LogListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Removes the next complete line from partial: up to its newline, or maxLineLength. */
  private cutLine(): string | undefined {
    const newline = this.partial.indexOf("\n")
    if (newline >= 0 && newline <= maxLineLength) {
      const line = this.partial.slice(0, newline).replace(/\r+$/, "")
      this.partial = this.partial.slice(newline + 1)
      return line
    }
    if (this.partial.length > maxLineLength) {
      const line = this.partial.slice(0, maxLineLength)
      this.partial = this.partial.slice(maxLineLength)
      return line
    }
    return undefined
  }
}
