// Runs in the renderer before the page, with access to Electron's IPC. It
// exposes window.slipwork and nothing else (contextIsolation keeps the page
// from reaching ipcRenderer itself).

import { contextBridge, ipcRenderer, webUtils } from "electron"

import type { EngineEvent, EngineNotification, SlipworkBridge } from "../../frontend/src/api/bridge"

const bridge: SlipworkBridge = {
  invoke: (method, params) => ipcRenderer.invoke("slipwork:invoke", method, params),

  upload: (request) =>
    ipcRenderer.invoke("slipwork:upload", {
      instance: request.instance,
      bucket: request.bucket,
      key: request.key,
      contentType: request.contentType,
      // The path of the file the person picked or dropped. The page can't
      // name a path itself; it can only hand over a File.
      path: webUtils.getPathForFile(request.file),
    }),

  download: (request) => ipcRenderer.invoke("slipwork:download", request),

  onNotification: (listener) => {
    const handler = (_event: unknown, notification: EngineNotification) => listener(notification)
    ipcRenderer.on("slipwork:notification", handler)
    return () => ipcRenderer.removeListener("slipwork:notification", handler)
  },

  onEngineEvent: (listener) => {
    const handler = (_event: unknown, engineEvent: EngineEvent) => listener(engineEvent)
    ipcRenderer.on("slipwork:engine-event", handler)
    return () => ipcRenderer.removeListener("slipwork:engine-event", handler)
  },
}

contextBridge.exposeInMainWorld("slipwork", bridge)
