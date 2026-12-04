// The renderer's only way to reach the engine. Every handler checks that the
// call comes from the app's own page, and the renderer may call only the
// methods engine.hello doesn't mark mainOnly. File paths never come from the
// renderer: uploads take the path of a file the person chose, downloads a
// path from a save dialog.

import { stat } from "node:fs/promises"
import { basename, isAbsolute } from "node:path"
import { type BrowserWindow, dialog, type IpcMainInvokeEvent, ipcMain } from "electron"

import type {
  DownloadOutcome,
  DownloadRequest,
  Envelope,
  UploadRequest,
} from "../../frontend/src/api/bridge"
import type { MethodInfo, MethodName } from "../../frontend/src/api/types"
import type { EngineClient } from "./engine-client"

/** JSON-RPC's code for an unknown method; also used for a refused one. */
const methodNotFound = -32601
/** JSON-RPC's code for invalid params. */
const invalidParams = -32602

/** The upload request after the preload turned the File into its path. */
type UploadWithPath = Omit<UploadRequest, "file"> & { path: string }

/**
 * Registers the IPC handlers. isAppPage decides whether a URL is one of the
 * app's own pages; methods is what engine.hello returned.
 */
export function registerIpc(
  engine: EngineClient,
  window: () => BrowserWindow | undefined,
  isAppPage: (url: string) => boolean,
  methods: MethodInfo[],
): void {
  const rendererMethods = new Set(methods.filter((m) => !m.mainOnly).map((m) => m.name))

  const fromApp = (event: IpcMainInvokeEvent) => isAppPage(event.senderFrame?.url ?? "")

  ipcMain.handle("slipwork:invoke", async (event, method: MethodName, params: unknown) => {
    if (!fromApp(event)) {
      return refusal(methodNotFound, "not from the app's page")
    }
    if (!rendererMethods.has(method)) {
      return refusal(methodNotFound, `the renderer may not call ${method}`)
    }
    return engine.request(method, params as never)
  })

  ipcMain.handle("slipwork:upload", async (event, request: UploadWithPath) => {
    if (!fromApp(event)) {
      return refusal(methodNotFound, "not from the app's page")
    }
    const problem = await checkUploadPath(request.path)
    if (problem) {
      return refusal(invalidParams, problem)
    }
    return engine.request("s3.upload", {
      instance: request.instance,
      bucket: request.bucket,
      key: request.key,
      path: request.path,
      contentType: request.contentType,
    })
  })

  ipcMain.handle(
    "slipwork:download",
    async (event, request: DownloadRequest): Promise<Envelope<DownloadOutcome>> => {
      if (!fromApp(event)) {
        return refusal(methodNotFound, "not from the app's page")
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

/** Explains why a path can't be uploaded, or returns undefined if it can. */
async function checkUploadPath(path: string): Promise<string | undefined> {
  if (typeof path !== "string" || !isAbsolute(path)) {
    return "the file has no absolute path"
  }
  try {
    const info = await stat(path)
    return info.isFile() ? undefined : `${path} is not a regular file`
  } catch {
    return `${path} can't be read`
  }
}

function refusal(code: number, message: string): Envelope<never> {
  return { ok: false, error: { code, message } }
}
