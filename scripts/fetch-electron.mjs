#!/usr/bin/env node
// Fetches Electron's official zip for a platform and architecture into a
// folder, under the name Forge's packager looks for, checked by the SHA-256
// pinned in src/desktop/electron-zips.json (from the release's
// SHASUMS256.txt). The Linux zips come through Nix instead
// (nix/aws-emulator-ui-deb.nix); this is for macOS and Windows builds.
//
// Usage: node scripts/fetch-electron.mjs <platform> <arch> <folder>
//   platform: darwin or win32; arch: x64 or arm64

import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { fetchVerified } from "./fetch-verified.mjs"

/** Reads the pins, refusing them when they're not for the Electron package.json pins. */
export async function electronPins(root) {
  const pins = JSON.parse(await readFile(join(root, "src/desktop/electron-zips.json"), "utf8"))
  const desktop = JSON.parse(await readFile(join(root, "src/desktop/package.json"), "utf8"))
  const pinned = desktop.devDependencies.electron
  if (pins.version !== pinned) {
    throw new Error(`electron-zips.json is for ${pins.version}, but package.json pins ${pinned}`)
  }
  return pins
}

/** Fetches the zip for platform and arch into folder; resolves with its path. */
export async function fetchElectron(root, platform, arch, folder) {
  const pins = await electronPins(root)
  const expected = pins.sha256[`${platform}-${arch}`]
  if (!expected) {
    throw new Error(`electron-zips.json pins no zip for ${platform}-${arch}`)
  }
  const name = `electron-v${pins.version}-${platform}-${arch}.zip`
  const url = `https://github.com/electron/electron/releases/download/v${pins.version}/${name}`
  const dest = join(folder, name)
  await fetchVerified(url, expected, dest)
  return dest
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [platform, arch, folder] = process.argv.slice(2)
  if (!platform || !arch || !folder) {
    console.error("usage: fetch-electron.mjs <platform> <arch> <folder>")
    process.exit(2)
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), "..")
  console.log(`fetch-electron: ${await fetchElectron(root, platform, arch, folder)}`)
}
