// The main process's security checks, as plain functions with no Electron in
// them, so test/guards.test.ts runs them under plain Node. ipc.ts, window.ts
// and main.ts wire them into Electron.

import { stat } from "node:fs/promises"
import { extname, isAbsolute, join, resolve, sep } from "node:path"
import type { ErrorKind } from "../../engine/src/errors.ts"
import { type MethodName, methodInfos } from "../../engine/src/protocol.ts"
import type { Envelope } from "../../frontend/src/api/bridge"

/** The host of every app:// URL: app://aws-emulator-ui/... */
export const appHost = "aws-emulator-ui"
export const appOrigin = `app://${appHost}`

/**
 * Whether a URL is one of the app's own pages: under app://aws-emulator-ui/, or on
 * Vite's dev server when the app runs on one (devUrl).
 */
export function isAppPage(url: string, devUrl: string | undefined): boolean {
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

/**
 * The one permission an app page may have: writing text to the clipboard
 * (navigator.clipboard.writeText), for copy buttons. Reading the clipboard
 * stays refused.
 */
export const clipboardWrite = "clipboard-sanitized-write"

/** Whether a page at url may have a permission it asked for. */
export function permissionAllowed(
  permission: string,
  url: string,
  isAppPage: (url: string) => boolean,
): boolean {
  return permission === clipboardWrite && isAppPage(url)
}

/**
 * Finds the file app:// serves for a path, never outside root. A path with
 * no file extension is a route in the UI, so it gets index.html.
 */
export async function rendererFile(root: string, path: string): Promise<string | undefined> {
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

/** The methods the renderer may call: those the protocol doesn't mark mainOnly. */
export function rendererMethods(): Set<MethodName> {
  const allowed = methodInfos().filter((m) => !m.mainOnly)
  return new Set(allowed.map((m) => m.name))
}

/** Refuses a method the renderer may not call, or returns undefined if it may. */
export function invokeRefusal(
  method: MethodName,
  allowed: Set<MethodName>,
): Envelope<never> | undefined {
  if (!allowed.has(method)) {
    return refusal("notFound", `the renderer may not call ${method}`)
  }
  return undefined
}

/** The methods that take an assembly's folder, all mainOnly. */
export const assemblyMethods = ["assembly.check", "assembly.strip", "assembly.deploy"] as const
export type AssemblyMethod = (typeof assemblyMethods)[number]

/** Any assembly method's params, as the preload sends them. */
export type AssemblyRequest = { assembly: string; destination?: string; [key: string]: unknown }

/**
 * Refuses an assembly call that isn't an assembly method, or names a folder
 * the person didn't choose in the folder dialog (ontology rule 7); returns
 * undefined if the call may go ahead.
 */
export function assemblyRefusal(
  method: string,
  params: AssemblyRequest,
  chosenFolders: Set<string>,
): Envelope<never> | undefined {
  if (!(assemblyMethods as readonly string[]).includes(method)) {
    return refusal("notFound", `${method} isn't an assembly method`)
  }
  for (const path of [params.assembly, params.destination]) {
    if (path !== undefined && !chosenFolders.has(path)) {
      return refusal("invalid", "use a folder chosen in the folder dialog")
    }
  }
  return undefined
}

/** Explains why a path can't be uploaded, or returns undefined if it can. */
export async function checkUploadPath(path: unknown): Promise<string | undefined> {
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

/** An error envelope, as the engine answers one. */
export function refusal(kind: ErrorKind, message: string): Envelope<never> {
  return { ok: false, error: { kind, message } }
}
