// Runs in the renderer before the page, with access to Electron's IPC. It
// exposes window.slipwork and nothing else (contextIsolation keeps the page
// from reaching ipcRenderer itself).

import { contextBridge, ipcRenderer, webUtils } from "electron"

import type { EngineNotification, SlipworkBridge } from "../../frontend/src/api/bridge"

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

  chooseFolder: (title) => ipcRenderer.invoke("slipwork:choose-folder", title),
  checkAssembly: (instance, assembly) =>
    ipcRenderer.invoke("slipwork:assembly", "assembly.check", { instance, assembly }),
  stripAssembly: (assembly, destination) =>
    ipcRenderer.invoke("slipwork:assembly", "assembly.strip", { assembly, destination }),
  deployAssembly: (instance, assembly, confirmUpdate) =>
    ipcRenderer.invoke("slipwork:assembly", "assembly.deploy", {
      instance,
      assembly,
      confirmUpdate,
    }),

  onNotification: (listener) => {
    const handler = (_event: unknown, notification: EngineNotification) => listener(notification)
    ipcRenderer.on("slipwork:notification", handler)
    return () => ipcRenderer.removeListener("slipwork:notification", handler)
  },
}

contextBridge.exposeInMainWorld("slipwork", bridge)
