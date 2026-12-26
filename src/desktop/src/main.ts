// The desktop app's main process: it holds the engine, answers the UI's calls
// through it, and owns the window. Only it talks to the engine; the renderer
// reaches it through the preload's window.awsEmulatorUi.
//
// Environment:
//   EMU_UI_RENDERER_DIR  the built UI (default: ../renderer next to this file)
//   EMU_UI_DEV_URL       load the UI from Vite's dev server instead; that page
//                          gets the whole bridge, so the Nix package unsets it

// First: on Windows, Squirrel's install events are answered and the app exits.
import "./squirrel-startup"

import { join } from "node:path"
import { app, type BrowserWindow, Menu } from "electron"

import { Engine } from "../../engine/src/engine.ts"
import { appOrigin, isAppPage } from "./guards"
import { registerIpc } from "./ipc"
import { createWindow, guardContents, registerAppScheme, serveRenderer } from "./window"

const devUrl = process.env.EMU_UI_DEV_URL
const rendererDir = process.env.EMU_UI_RENDERER_DIR ?? join(__dirname, "..", "renderer")

let window: BrowserWindow | undefined
let shutDown = false

// Managed emulators run under a watchdog, run by this same binary as plain
// Node: it stops the emulator if this process dies without stopping it.
const engine = new Engine(
  {
    version: app.getVersion(),
    catalogs: join(__dirname, "catalogs"),
    // Downloaded catalogs, and Sigstore's trusted root that verifies them.
    appData: app.getPath("userData"),
    watchdog: { node: process.execPath, script: join(__dirname, "watchdog.cjs") },
    deployWorker: { node: process.execPath, script: join(__dirname, "deploy-worker.cjs") },
    // The image a container instance runs: its Dockerfile, entrypoint and release.
    imageDir: join(__dirname, "container"),
  },
  (method, params) => window?.webContents.send("aws-emulator-ui:notification", { method, params }),
)

/** Whether a URL is one of the app's own pages, here (with or without a dev server). */
const isOwnPage = (url: string) => isAppPage(url, devUrl)

registerAppScheme()

app.whenReady().then(() => {
  // No menu bar: the app has no menu commands, and Electron's default menu
  // (File, Edit, View, Window) only adds reload, zoom and developer tools.
  Menu.setApplicationMenu(null)
  guardContents(isOwnPage)
  serveRenderer(rendererDir)
  registerIpc(engine, () => window, isOwnPage)

  window = createWindow(
    devUrl ?? `${appOrigin}/`,
    join(__dirname, "preload.cjs"),
    join(__dirname, "window-icon.png"),
  )
  window.on("closed", () => {
    window = undefined
  })
})

app.on("window-all-closed", () => {
  app.quit()
})

// Before quitting, stop the instances this app started, and wait. External
// instances keep running.
app.on("before-quit", (event) => {
  if (shutDown) {
    return
  }
  event.preventDefault()
  void engine.shutdown().finally(() => {
    shutDown = true
    app.quit()
  })
})

// Ctrl-C in a terminal, or a system shutdown: quit the same way.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => app.quit())
}
