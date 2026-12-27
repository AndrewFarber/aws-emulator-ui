// Squirrel.Windows' install events (src/squirrel.ts), under plain Node.

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { squirrelEvent } from "../src/squirrel.ts"

const exe = "C:\\Users\\p\\AppData\\Local\\aws_emulator_ui\\app-0.0.2\\aws-emulator-ui.exe"
const updateExe = "C:\\Users\\p\\AppData\\Local\\aws_emulator_ui\\Update.exe"

describe("Squirrel events", () => {
  test("installed or updated: add the Start menu shortcut (only), through Update.exe beside the version folder", () => {
    for (const flag of ["--squirrel-install", "--squirrel-updated"]) {
      assert.deepEqual(squirrelEvent([exe, flag, "0.0.2"], exe), {
        updateExe,
        updateArgs: ["--createShortcut=aws-emulator-ui.exe", "--shortcut-locations=StartMenu"],
      })
    }
  })

  test("about to be uninstalled: remove the Start menu shortcut", () => {
    assert.deepEqual(squirrelEvent([exe, "--squirrel-uninstall", "0.0.2"], exe), {
      updateExe,
      updateArgs: ["--removeShortcut=aws-emulator-ui.exe", "--shortcut-locations=StartMenu"],
    })
  })

  test("replaced by a newer version: just quit", () => {
    assert.deepEqual(squirrelEvent([exe, "--squirrel-obsolete", "0.0.2"], exe), { updateExe })
  })

  test("a normal start, and the first run after installing, aren't events", () => {
    assert.equal(squirrelEvent([exe], exe), undefined)
    assert.equal(squirrelEvent([exe, "--squirrel-firstrun"], exe), undefined)
    assert.equal(squirrelEvent([exe, "C:\\some\\folder"], exe), undefined)
  })
})
