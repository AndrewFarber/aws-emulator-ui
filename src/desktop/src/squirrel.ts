// Squirrel.Windows, which installs the app on Windows, runs it with a flag at
// each step of its life: installed, updated, about to be uninstalled, replaced
// by a newer version. The app answers by adding or removing its Start menu
// shortcut through Squirrel's Update.exe, then quits at once, before it starts
// an engine or opens a window. A plain function, so its tests run anywhere.

import { basename, win32 } from "node:path"

/** What a Squirrel event asks the app to do before it quits: Update.exe's arguments, if any. */
export interface SquirrelEvent {
  /** Update.exe beside the app's version folder: %LocalAppData%\<app>\Update.exe. */
  updateExe: string
  updateArgs?: string[]
}

/**
 * The Squirrel event in the app's arguments, or undefined when it was started
 * normally (on its first run after installing, too: --squirrel-firstrun).
 */
export function squirrelEvent(argv: string[], execPath: string): SquirrelEvent | undefined {
  const flag = argv[1]
  // Squirrel installs each version in %LocalAppData%\<app>\app-<version>\.
  const updateExe = win32.resolve(win32.dirname(execPath), "..", "Update.exe")
  const shortcut = basename(execPath.replaceAll("\\", "/"))
  // Without a location, Squirrel adds a Desktop shortcut too (and again on each update).
  const where = "--shortcut-locations=StartMenu"
  switch (flag) {
    case "--squirrel-install":
    case "--squirrel-updated":
      return { updateExe, updateArgs: [`--createShortcut=${shortcut}`, where] }
    case "--squirrel-uninstall":
      return { updateExe, updateArgs: [`--removeShortcut=${shortcut}`, where] }
    case "--squirrel-obsolete":
      return { updateExe }
    default:
      return undefined
  }
}
