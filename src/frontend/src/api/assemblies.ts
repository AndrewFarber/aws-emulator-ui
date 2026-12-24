// Assemblies: choosing a synthesized CDK app's folder, checking it, stripping
// its custom resources, and deploying it. Every path comes from a folder the
// person chose in the system's dialog; the desktop app refuses any other.

import type { RegionParams } from "@/api/types"
import type { FolderChoice } from "./bridge"
import { unwrap } from "./client"
import type { AssemblyCheck, DeploymentProgress, DeployResult, StripReport } from "./types"

/** The error code for a deployment that would update stacks that already exist. */
export const updateNeedsConfirmation = "UpdateNeedsConfirmation"

export const assemblies = {
  chooseFolder: (title: string): Promise<FolderChoice> => window.awsEmulatorUi.chooseFolder(title),

  // A check reads the release's catalog: the same in every region.
  check: async (instance: string, assembly: string): Promise<AssemblyCheck> =>
    unwrap(await window.awsEmulatorUi.checkAssembly(instance, assembly)),

  strip: async (assembly: string, destination: string): Promise<StripReport> =>
    unwrap(await window.awsEmulatorUi.stripAssembly(assembly, destination)),

  deploy: async (
    where: RegionParams,
    assembly: string,
    confirmUpdate: boolean,
  ): Promise<DeployResult> =>
    unwrap(
      await window.awsEmulatorUi.deployAssembly(
        where.instance,
        where.region,
        assembly,
        confirmUpdate,
      ),
    ),

  /** Calls listener with each line of a deployment's progress on the instance. */
  onProgress: (instance: string, listener: (progress: DeploymentProgress) => void) =>
    window.awsEmulatorUi.onNotification((notification) => {
      if (
        notification.method === "deployment.progress" &&
        notification.params.instance === instance
      ) {
        listener(notification.params)
      }
    }),
}
