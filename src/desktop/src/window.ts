// The window and the app:// scheme that serves the built UI.

import { stat } from "node:fs/promises"
import { extname, join, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { app, BrowserWindow, net, protocol, session } from "electron"

/** The host of every app:// URL: app://slipwork/... */
const appHost = "slipwork"
export const appOrigin = `app://${appHost}`

/**
 * The UI loads only its own files. Inline styles are allowed because the UI
 * library sets style attributes; scripts are not.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ")

/** Registers app:// as a secure, standard scheme. Call before the app is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ])
}

/** Serves files from rendererDir at app://slipwork/. */
export function serveRenderer(rendererDir: string): void {
  const root = resolve(rendererDir)
  protocol.handle("app", async (request) => {
    const url = new URL(request.url)
    if (url.host !== appHost) {
      return new Response("Not found", { status: 404 })
    }

    const file = await rendererFile(root, decodeURIComponent(url.pathname))
    if (!file) {
      return new Response("Not found", { status: 404 })
    }
    const served = await net.fetch(pathToFileURL(file).toString())
    const headers = new Headers(served.headers)
    headers.set("Content-Security-Policy", contentSecurityPolicy)
    return new Response(served.body, { status: served.status, headers })
  })
}

/**
 * Finds the file for a path, never outside root. A path with no file
 * extension is a route in the UI, so it gets index.html.
 */
async function rendererFile(root: string, path: string): Promise<string | undefined> {
  const candidate = resolve(root, `.${path}`)
  if (candidate !== root && !candidate.startsWith(root + sep)) {
    return undefined
  }
  try {
    const info = await stat(candidate)
    if (info.isFile()) {
      return candidate
    }
  } catch {
    // Not a file; maybe a route.
  }
  if (extname(path) === "") {
    return join(root, "index.html")
  }
  return undefined
}

/**
 * The one permission an app page may have: writing text to the clipboard
 * (navigator.clipboard.writeText), for copy buttons. Reading the clipboard
 * stays refused.
 */
const clipboardWrite = "clipboard-sanitized-write"

/**
 * Locks every page down: no navigation away from the app, no new windows,
 * and no permission prompts (camera, notifications, clipboard reads and the
 * like); only writing to the clipboard is allowed.
 */
export function guardContents(isAppPage: (url: string) => boolean): void {
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-navigate", (navigation) => {
      if (!isAppPage(navigation.url)) {
        navigation.preventDefault()
      }
    })
    contents.setWindowOpenHandler(() => ({ action: "deny" }))
  })
  session.defaultSession.setPermissionRequestHandler((contents, permission, decide) => {
    decide(permission === clipboardWrite && isAppPage(contents.getURL()))
  })
}

/** Opens the main window on startUrl. */
export function createWindow(startUrl: string, preloadPath: string): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    title: "Slipwork",
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  void window.loadURL(startUrl)
  return window
}
