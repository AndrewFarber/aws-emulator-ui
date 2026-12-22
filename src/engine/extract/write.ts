// Writes a release's catalog and models into the catalogs folder.

import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { constants, gzipSync } from "node:zlib"

import { type Catalog, catalogFile, catalogFormat, modelFile } from "../src/catalog/catalog.ts"
import type { CatalogManifest } from "../src/catalog/download.ts"
import type { ExtractResult } from "./extract.ts"

/**
 * Writes result to dir/<release>/, replacing every other release's folder in
 * dir: AWS Emulator UI ships only the release the aws-emulator flake input pins. It removes only folders
 * that hold a catalog.json, so nothing else in dir is ever deleted.
 */
export function writeCatalog(result: ExtractResult, dir: string): void {
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    const folder = join(dir, name)
    if (existsSync(join(folder, catalogFile))) {
      rmSync(folder, { recursive: true })
    }
  }
  const folder = join(dir, result.catalog.release)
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

/**
 * The manifest of a release's catalog folder, as the publish-catalog workflow
 * attests it: the release, the format this extractor writes, and each file's
 * SHA-256. The app downloads only the files it names, and keeps them only when
 * its format is the app's and every digest matches.
 */
export function catalogManifest(folder: string): CatalogManifest {
  const catalog = JSON.parse(readFileSync(join(folder, catalogFile), "utf8")) as Catalog
  const files: Record<string, string> = {}
  for (const name of readdirSync(folder).sort()) {
    files[name] = createHash("sha256")
      .update(readFileSync(join(folder, name)))
      .digest("hex")
  }
  return { release: catalog.release, format: catalogFormat, files }
}
