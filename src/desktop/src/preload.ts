// Runs in the renderer before the page, with access to Electron's IPC. It
// exposes window.awsEmulatorUi and nothing else (contextIsolation keeps the page
// from reaching ipcRenderer itself).

import { contextBridge, ipcRenderer, webUtils } from "electron"

import type { AwsEmulatorUiBridge, EngineNotification } from "../../frontend/src/api/bridge"

const bridge: AwsEmulatorUiBridge = {
  invoke: (method, params) => ipcRenderer.invoke("aws-emulator-ui:invoke", method, params),

  upload: (request) =>
    ipcRenderer.invoke("aws-emulator-ui:upload", {
      instance: request.instance,
      region: request.region,
      bucket: request.bucket,
      key: request.key,
      contentType: request.contentType,
      // The path of the file the person picked or dropped. The page can't
      // name a path itself; it can only hand over a File.
      path: webUtils.getPathForFile(request.file),
    }),

  download: (request) => ipcRenderer.invoke("aws-emulator-ui:download", request),

  chooseFolder: (title) => ipcRenderer.invoke("aws-emulator-ui:choose-folder", title),
  checkAssembly: (instance, assembly) =>
    ipcRenderer.invoke("aws-emulator-ui:assembly", "assembly.check", { instance, assembly }),
  stripAssembly: (assembly, destination) =>
    ipcRenderer.invoke("aws-emulator-ui:assembly", "assembly.strip", { assembly, destination }),
  deployAssembly: (instance, region, assembly, confirmUpdate) =>
    ipcRenderer.invoke("aws-emulator-ui:assembly", "assembly.deploy", {
      instance,
      region,
      assembly,
      confirmUpdate,
    }),

  onNotification: (listener) => {
    const handler = (_event: unknown, notification: EngineNotification) => listener(notification)
    ipcRenderer.on("aws-emulator-ui:notification", handler)
    return () => ipcRenderer.removeListener("aws-emulator-ui:notification", handler)
  },
}

contextBridge.exposeInMainWorld("awsEmulatorUi", bridge)
