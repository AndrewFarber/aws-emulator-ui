#!/usr/bin/env node
// Fetches the shipped catalog (src/engine/shipped-catalog.json) into
// src/engine/catalogs/<release>/, every file from this repository's GitHub
// release catalog-<release>, each checked by the SHA-256 the manifest names.
// `just dev-catalog-install` does the same through Nix (nix/catalog.nix); this is for
// builds without Nix: macOS and Windows in CI.
//
// Usage: node scripts/fetch-catalog.mjs [base URL]
//   base URL defaults to https://github.com/<repository>/releases/download, the
//   repository being $GITHUB_REPOSITORY or AndrewFarber/aws-emulator-ui.

import { lstat, readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { eachLimited, fetchVerified } from "./fetch-verified.mjs"

/** How many files download at once. */
const parallel = 8

/** Fetches the catalog the root's manifest names, from base; resolves with its folder. */
export async function fetchCatalog(root, base) {
  const { release } = JSON.parse(await readFile(join(root, "src/engine/release.json"), "utf8"))
  if (!/^\d+\.\d+\.\d+$/.test(release ?? "")) {
    throw new Error(`release.json names no release: ${release}`)
  }
  const manifest = JSON.parse(await readFile(join(root, "src/engine/shipped-catalog.json"), "utf8"))
  const catalogs = join(root, "src/engine/catalogs")
  // `just dev-catalog-install` links it into the read-only Nix store: never write there.
  const link = await lstat(catalogs).catch(() => undefined)
  if (link?.isSymbolicLink()) {
    throw new Error(`${catalogs} is a link (just dev-catalog-install's): remove it first`)
  }
  const folder = join(catalogs, release)
  const files = Object.entries(manifest.files)
  await eachLimited(files, parallel, ([name, hash]) =>
    fetchVerified(`${base}/catalog-${release}/${name}`, hash, join(folder, name)),
  )
  return folder
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..")
  const repository = process.env.GITHUB_REPOSITORY ?? "AndrewFarber/aws-emulator-ui"
  const base = process.argv[2] ?? `https://github.com/${repository}/releases/download`
  const folder = await fetchCatalog(root, base)
  console.log(`fetch-catalog: ${folder}`)
}
