// The contract between the UI and the desktop app's main process: what the
// preload script exposes as `window.awsEmulatorUi`. Types only, so the desktop
// app's main process and preload import this file too.

import type {
  AssemblyCheck,
  DeployResult,
  Envelope,
  MethodName,
  Methods,
  Notifications,
  StripReport,
} from "./types"

export type { Envelope }

/** One file to upload, as the person picked or dropped it. */
export interface UploadRequest {
  instance: string
  region: string
  bucket: string
  key: string
  file: File
  contentType?: string
}

/** One object to download; the person picks where in a save dialog. */
export interface DownloadRequest {
  instance: string
  region: string
  bucket: string
  key: string
  /** The file name the save dialog suggests. */
  suggestedName: string
}

export type DownloadOutcome = { canceled: true } | { canceled: false; path: string; size: number }

/** A folder the person chose in the system's folder dialog. */
export type FolderChoice = { canceled: true } | { canceled: false; path: string }

/** A notification from the engine. */
export type EngineNotification = {
  [M in keyof Notifications]: { method: M; params: Notifications[M] }
}[keyof Notifications]

export interface AwsEmulatorUiBridge {
  /** Calls an engine method the renderer may call (not mainOnly). */
  invoke<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Envelope<Methods[M]["result"]>>
  /** Uploads a file the person chose; the main process sends its path. */
  upload(request: UploadRequest): Promise<Envelope<Record<string, never>>>
  /** Downloads an object to a file the person picks. */
  download(request: DownloadRequest): Promise<Envelope<DownloadOutcome>>
  /**
   * Asks the person to choose a folder. Only folders chosen this way can be
   * checked, stripped or deployed (ontology rule 7).
   */
  chooseFolder(title: string): Promise<FolderChoice>
  /** Every stack resource of a chosen assembly, and whether the release creates its type. */
  checkAssembly(instance: string, assembly: string): Promise<Envelope<AssemblyCheck>>
  /** Strips a chosen assembly's custom resources into a chosen destination. */
  stripAssembly(assembly: string, destination: string): Promise<Envelope<StripReport>>
  /** Deploys a chosen assembly onto a managed instance, in one of its regions (rule 16). */
  deployAssembly(
    instance: string,
    region: string,
    assembly: string,
    confirmUpdate: boolean,
  ): Promise<Envelope<DeployResult>>
  /** Listens for engine notifications; returns a function that stops listening. */
  onNotification(listener: (notification: EngineNotification) => void): () => void
}

declare global {
  interface Window {
    awsEmulatorUi: AwsEmulatorUiBridge
  }
}
