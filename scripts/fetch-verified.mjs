// Downloads for builds without Nix (macOS and Windows in CI), where Nix's
// fetchurl can't pin them: each file fetched by URL and kept only when its
// SHA-256 is the one pinned. Plain Node, no dependencies, so it runs on every
// platform. scripts/fetch-catalog.mjs and scripts/fetch-electron.mjs use it;
// `just test-ci` tests it (fetch-verified.test.mjs).

import { createHash } from "node:crypto"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

/** The SHA-256 of some bytes, in hex. */
export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

/**
 * Fetches url into dest, refusing it unless its SHA-256 is expected. A file
 * already at dest with that hash is kept as it is. Written beside dest and
 * renamed into place last, so a failed download leaves nothing at dest.
 */
export async function fetchVerified(url, expected, dest) {
  if (!/^[0-9a-f]{64}$/.test(expected)) {
    throw new Error(`${dest}: '${expected}' isn't a SHA-256`)
  }
  const existing = await readFile(dest).catch(() => undefined)
  if (existing && sha256(existing) === expected) {
    return
  }
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${url}: ${response.status} ${response.statusText}`)
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  const actual = sha256(bytes)
  if (actual !== expected) {
    throw new Error(`${url}: SHA-256 is ${actual}, not ${expected}`)
  }
  await mkdir(dirname(dest), { recursive: true })
  const partial = `${dest}.partial`
  try {
    await writeFile(partial, bytes)
    await rename(partial, dest)
  } finally {
    await rm(partial, { force: true })
  }
}

/** Runs task on every item, at most limit at once; rejects with the first failure. */
export async function eachLimited(items, limit, task) {
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const item = items[next]
      next += 1
      await task(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}
