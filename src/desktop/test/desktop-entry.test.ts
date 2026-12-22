// The app's window has to match its desktop entry, or Linux shells show it as an
// unknown app with a generic icon. Electron names the window's X11 WM_CLASS and its
// Wayland app ID after package.json's name, and both packages install the entry as
// aws-emulator-ui.desktop (nix/aws-emulator-ui.nix, forge.config.mjs).

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const desktopEntryName = "aws-emulator-ui"

test("package.json's name is the desktop entry's", () => {
  const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  assert.equal(packageJson.name, desktopEntryName)
  assert.equal(packageJson.productName, undefined, "productName would rename the window's class")
})
