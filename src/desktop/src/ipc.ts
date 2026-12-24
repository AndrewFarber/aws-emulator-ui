// The renderer's only way to reach the engine. Every handler checks that the
// call comes from the app's own page, and the renderer may call only the
// methods the protocol doesn't mark mainOnly. File paths never come from the
// renderer: uploads take the path of a file the person chose, downloads a
// path from a save dialog. The checks themselves are in guards.ts.

import { basename } from "node:path"
import {
  type BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  type OpenDialogOptions,
} from "electron"
import type { Engine } from "../../engine/src/engine.ts"
import type { MethodName } from "../../engine/src/protocol.ts"
import type {
  DownloadOutcome,
  DownloadRequest,
  Envelope,
  FolderChoice,
  UploadRequest,
} from "../../frontend/src/api/bridge"
import {
  type AssemblyMethod,
  type AssemblyRequest,
  assemblyRefusal,
  checkUploadPath,
  invokeRefusal,
  refusal,
  rendererMethods,
} from "./guards"

/** The upload request after the preload turned the File into its path. */
type UploadWithPath = Omit<UploadRequest, "file"> & { path: string }

/**
 * Registers the IPC handlers. isAppPage decides whether a URL is one of the
 * app's own pages.
 */
export function registerIpc(
  engine: Engine,
  window: () => BrowserWindow | undefined,
  isAppPage: (url: string) => boolean,
): void {
  const allowedMethods = rendererMethods()

  const fromApp = (event: IpcMainInvokeEvent) => isAppPage(event.senderFrame?.url ?? "")

  // Folders the person chose in a folder dialog: the only paths the assembly
  // methods take (ontology rule 7). The renderer can name one it was given,
  // never invent one.
  const chosenFolders = new Set<string>()
  ipcMain.handle(
    "aws-emulator-ui:choose-folder",
    async (event, title: string): Promise<FolderChoice> => {
      if (!fromApp(event)) {
        return { canceled: true }
      }
      const parent = window()
      const options: OpenDialogOptions = {
        title: String(title),
        properties: ["openDirectory", "createDirectory"],
      }
      const choice = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options)
      const path = choice.filePaths[0]
      if (choice.canceled || !path) {
        return { canceled: true }
      }
      chosenFolders.add(path)
      return { canceled: false, path }
    },
  )

  ipcMain.handle(
    "aws-emulator-ui:assembly",
    async (event, method: AssemblyMethod, params: AssemblyRequest) => {
      if (!fromApp(event)) {
        return refusal("invalid", "not from the app's page")
      }
      const refused = assemblyRefusal(method, params, chosenFolders)
      if (refused) {
        return refused
      }
      return engine.request(method, params as never)
    },
  )

  ipcMain.handle("aws-emulator-ui:invoke", async (event, method: MethodName, params: unknown) => {
    if (!fromApp(event)) {
      return refusal("invalid", "not from the app's page")
    }
    const refused = invokeRefusal(method, allowedMethods)
    if (refused) {
      return refused
    }
    return engine.request(method, params as never)
  })

  ipcMain.handle("aws-emulator-ui:upload", async (event, request: UploadWithPath) => {
    if (!fromApp(event)) {
      return refusal("invalid", "not from the app's page")
    }
    const problem = await checkUploadPath(request.path)
    if (problem) {
      return refusal("invalid", problem)
    }
    return engine.request("s3.upload", {
      instance: request.instance,
      region: request.region,
      bucket: request.bucket,
      key: request.key,
      path: request.path,
      contentType: request.contentType,
    })
  })

  ipcMain.handle(
    "aws-emulator-ui:download",
    async (event, request: DownloadRequest): Promise<Envelope<DownloadOutcome>> => {
      if (!fromApp(event)) {
        return refusal("invalid", "not from the app's page")
      }
      const parent = window()
      const options = { defaultPath: basename(request.suggestedName) }
      const choice = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options)
      if (choice.canceled || !choice.filePath) {
        return { ok: true, result: { canceled: true } }
      }
      const saved = await engine.request("s3.download", {
        instance: request.instance,
        region: request.region,
        bucket: request.bucket,
        key: request.key,
        path: choice.filePath,
      })
      if (!saved.ok) {
        return saved
      }
      return {
        ok: true,
        result: { canceled: false, path: choice.filePath, size: saved.result.size },
      }
    },
  )
}
