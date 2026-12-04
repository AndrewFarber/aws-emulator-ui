// The contract between the UI and the desktop app's main process: what the
// preload script exposes as `window.slipwork`. Types only, so the desktop
// app's main process and preload import this file too.

import type { ErrorData, MethodName, Methods, Notifications } from "./types"

/** A JSON-RPC error from the engine, or from the main process refusing a call. */
export interface RpcErrorObject {
  code: number
  message: string
  data?: ErrorData
}

/**
 * A call's outcome. Errors travel as values: Electron's IPC drops an Error's
 * own fields, so a thrown error would lose its kind and code.
 */
export type Envelope<T> = { ok: true; result: T } | { ok: false; error: RpcErrorObject }

/** One file to upload, as the person picked or dropped it. */
export interface UploadRequest {
  instance: string
  bucket: string
  key: string
  file: File
  contentType?: string
}

/** One object to download; the person picks where in a save dialog. */
export interface DownloadRequest {
  instance: string
  bucket: string
  key: string
  /** The file name the save dialog suggests. */
  suggestedName: string
}

export type DownloadOutcome = { canceled: true } | { canceled: false; path: string; size: number }

/** A notification from the engine. */
export type EngineNotification = {
  [M in keyof Notifications]: { method: M; params: Notifications[M] }
}[keyof Notifications]

/**
 * The engine process's life: "restarted" after a crash (subscriptions are
 * gone; subscribe again), "failed" when it crashed again and stays down.
 */
export type EngineEvent = "restarted" | "failed"

export interface SlipworkBridge {
  /** Calls an engine method the renderer may call (not mainOnly). */
  invoke<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Envelope<Methods[M]["result"]>>
  /** Uploads a file the person chose; the main process sends its path. */
  upload(request: UploadRequest): Promise<Envelope<Record<string, never>>>
  /** Downloads an object to a file the person picks. */
  download(request: DownloadRequest): Promise<Envelope<DownloadOutcome>>
  /** Listens for engine notifications; returns a function that stops listening. */
  onNotification(listener: (notification: EngineNotification) => void): () => void
  /** Listens for the engine process restarting or failing. */
  onEngineEvent(listener: (event: EngineEvent) => void): () => void
}

declare global {
  interface Window {
    slipwork: SlipworkBridge
  }
}
