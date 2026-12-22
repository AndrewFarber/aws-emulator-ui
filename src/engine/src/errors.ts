// Errors the engine returns to the app. Each carries a kind, so the app can
// tell a refused request from an instance's own error without reading text.

/** Why a method failed. */
export type ErrorKind =
  /** The request conflicts with an instance's state: a busy port, an external instance. */
  | "conflict"
  /** Something the method needs isn't there: no emulator binary, no catalog. */
  | "unavailable"
  /** The instance doesn't implement the operation (it answered 501). */
  | "unsupported"
  /** No such instance, service, operation or shape. */
  | "notFound"
  /** The params or the operation's input are wrong. */
  | "invalid"
  /** Any other error the instance returned; its error code is in `code`. */
  | "instance"

/** An error with a kind, and the instance's error code when it came from one. */
export class EngineError extends Error {
  readonly kind: ErrorKind
  readonly code?: string

  constructor(kind: ErrorKind, message: string, code?: string) {
    super(message)
    this.name = "EngineError"
    this.kind = kind
    this.code = code
  }
}

/**
 * What crosses to the app: Electron's IPC keeps plain data, not an Error's own
 * fields. No kind means an unexpected error, a bug in the engine.
 */
export interface ErrorData {
  kind?: ErrorKind
  message: string
  code?: string
}

/** Turns any thrown value into ErrorData. */
export function toErrorData(error: unknown): ErrorData {
  if (error instanceof EngineError) {
    return { kind: error.kind, message: error.message, code: error.code }
  }
  const message = error instanceof Error ? error.message : String(error)
  return { message }
}
