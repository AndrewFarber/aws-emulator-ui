// Writes a release's catalog and models into the catalogs folder.

import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { constants, gzipSync } from "node:zlib"

import { catalogFile, modelFile } from "../src/catalog/catalog.ts"
import type { ExtractResult } from "./extract.ts"

/**
 * Writes result to dir/<release>/, replacing that release's folder. Every
 * other release's catalog stays: slipwork ships one for each release people
 * may run, and old ones are removed by hand.
 */
export function writeCatalog(result: ExtractResult, dir: string): void {
  const folder = join(dir, result.catalog.release)
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, catalogFile), `${JSON.stringify(result.catalog, null, 1)}\n`)
  for (const [service, model] of result.models) {
    writeFileSync(join(folder, modelFile(service)), gzipJson(model))
  }
}

/**
 * Value as compact JSON, gzip-compressed. Node writes no timestamp into the
 * gzip header, so the same model always gives the same bytes.
 */
function gzipJson(value: unknown): Buffer {
  const json = JSON.stringify(value)
  return gzipSync(json, { level: constants.Z_BEST_COMPRESSION })
}
