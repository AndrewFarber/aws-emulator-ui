// Assemblies: choosing a synthesized CDK app's folder, checking it, stripping
// its custom resources, and deploying it. Every path comes from a folder the
// person chose in the system's dialog; the desktop app refuses any other.

import type { Envelope, FolderChoice } from "./bridge"
import { EngineError } from "./client"
import type { AssemblyCheck, DeploymentProgress, DeployResult, StripReport } from "./types"

function unwrap<T>(envelope: Envelope<T>): T {
  if (!envelope.ok) {
    throw new EngineError(envelope.error)
  }
  return envelope.result
}

/** The error code for a deployment that would update stacks that already exist. */
export const updateNeedsConfirmation = "UpdateNeedsConfirmation"

export const assemblies = {
  chooseFolder: (title: string): Promise<FolderChoice> => window.slipwork.chooseFolder(title),

  check: async (instance: string, assembly: string): Promise<AssemblyCheck> =>
    unwrap(await window.slipwork.checkAssembly(instance, assembly)),

  strip: async (assembly: string, destination: string): Promise<StripReport> =>
    unwrap(await window.slipwork.stripAssembly(assembly, destination)),

  deploy: async (
    instance: string,
    assembly: string,
    confirmUpdate: boolean,
  ): Promise<DeployResult> =>
    unwrap(await window.slipwork.deployAssembly(instance, assembly, confirmUpdate)),

  /** Calls listener with each line of a deployment's progress on the instance. */
  onProgress: (instance: string, listener: (progress: DeploymentProgress) => void) =>
    window.slipwork.onNotification((notification) => {
      if (
        notification.method === "deployment.progress" &&
        notification.params.instance === instance
      ) {
        listener(notification.params)
      }
    }),
}
