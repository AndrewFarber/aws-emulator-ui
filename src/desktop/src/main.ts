// The desktop app's main process: it runs slipwork-engine, relays the UI's
// calls to it, and owns the window. It never holds an instance's keys.
//
// Environment:
//   SLIPWORK_ENGINE        the slipwork-engine binary (default: on PATH)
//   SLIPWORK_RENDERER_DIR  the built UI (default: ../renderer next to this file)
//   SLIPWORK_DEV_URL       load the UI from Vite's dev server instead; that page
//                          gets the whole bridge, so the Nix package unsets it

import { join } from "node:path"
import { app, type BrowserWindow, dialog } from "electron"

import { protocolVersion } from "../../frontend/src/api/types"
import { EngineClient } from "./engine-client"
import { registerIpc } from "./ipc"
import { appOrigin, createWindow, guardContents, registerAppScheme, serveRenderer } from "./window"

const devUrl = process.env.SLIPWORK_DEV_URL
const rendererDir = process.env.SLIPWORK_RENDERER_DIR ?? join(__dirname, "..", "renderer")
const engine = new EngineClient(process.env.SLIPWORK_ENGINE ?? "slipwork-engine", [])

let window: BrowserWindow | undefined
let engineClosed = false

/** Whether a URL is one of the app's own pages. */
function isAppPage(url: string): boolean {
  if (url.startsWith(`${appOrigin}/`)) {
    return true
  }
  return devUrl !== undefined && sameOrigin(url, devUrl)
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin
  } catch {
    return false
  }
}

registerAppScheme()

app.whenReady().then(async () => {
  guardContents(isAppPage)
  serveRenderer(rendererDir)
  engine.start()

  const hello = await engine.request("engine.hello", {
    protocol: protocolVersion,
    client: `slipwork-desktop ${app.getVersion()}`,
  })
  if (!hello.ok) {
    dialog.showErrorBox("Slipwork can't start", `The engine refused: ${hello.error.message}`)
    app.quit()
    return
  }

  registerIpc(engine, () => window, isAppPage, hello.result.methods ?? [])
  engine.onNotification((notification) => {
    window?.webContents.send("slipwork:notification", notification)
  })
  engine.onEvent((event) => {
    window?.webContents.send("slipwork:engine-event", event)
    if (event === "failed") {
      dialog.showErrorBox("Slipwork's engine stopped", "It crashed twice. Restart Slipwork.")
    }
  })

  window = createWindow(devUrl ?? `${appOrigin}/`, join(__dirname, "preload.cjs"))
  window.on("closed", () => {
    window = undefined
  })
})

app.on("window-all-closed", () => {
  app.quit()
})

// Before quitting, close the engine and wait: it stops the instances this
// app started. External instances keep running.
app.on("before-quit", (event) => {
  if (engineClosed) {
    return
  }
  event.preventDefault()
  void engine.close().finally(() => {
    engineClosed = true
    app.quit()
  })
})
