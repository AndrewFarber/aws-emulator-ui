// Downloads a release's catalog from the project's GitHub releases, when the
// person asks (ontology rule 13). The publish-catalog workflow publishes each
// catalog as the release catalog-<release>-format-<format> (catalogTag): its
// files, a manifest of their SHA-256 digests and their format, and the
// manifest's attestation. A catalog is kept only when
// the attestation verifies and every file matches the manifest; it is written
// into a folder of its own first and moved into place last, so a failed
// download leaves nothing behind.

import { createHash, randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { EngineError } from "../errors.ts"
import type { Workflow } from "./attestation.ts"
import { catalogFile, catalogFormat, catalogTag } from "./catalog.ts"

/** Where catalogs are published, and which workflow signs them. */
export const catalogPublisher = {
  /** Each release's catalog is under its tag: catalog-<release>-format-<format>/. */
  releasesUrl: "https://github.com/AndrewFarber/aws-emulator-ui/releases/download",
  workflow: {
    repository: "AndrewFarber/aws-emulator-ui",
    path: ".github/workflows/publish-catalog.yml",
    ref: "refs/heads/main",
  } satisfies Workflow,
}

/** The manifest's file name, and its attestation's (a Sigstore bundle). */
export const manifestFile = "manifest.json"
export const attestationFile = "manifest.sigstore.json"

/** What the publish-catalog workflow attests: the release, its format, and every file's digest. */
export interface CatalogManifest {
  release: string
  /** The catalog's format: catalogFormat when the extractor wrote it. */
  format: number
  /** Each file's SHA-256, in hex, by name: catalog.json and every <service>.json.gz. */
  files: Record<string, string>
}

/** A release as the engine accepts one to download: "1.0.1325". */
const releasePattern = /^\d+\.\d+\.\d+$/

/** A file a catalog may hold: catalog.json, or a service's model. No paths. */
const filePattern = /^(catalog\.json|[a-z0-9-]+\.json\.gz)$/

/** The largest file the engine downloads; the biggest model is about 2 MB. */
const maxFileBytes = 64 * 1024 * 1024

/** How many files download at once. */
const parallelDownloads = 8

export interface DownloadOptions {
  release: string
  /** The folder of downloaded catalogs; the catalog lands in <catalogs>/<release>. */
  catalogs: string
  /** The folder for a download in progress; on the same file system as catalogs. */
  partial: string
  /** Where catalogs are published: catalogPublisher.releasesUrl, or a test's server. */
  releasesUrl: string
  /** Throws unless the attestation is the manifest's, signed by the publisher's workflow. */
  verify: (attestation: unknown, manifest: Buffer) => Promise<void>
}

/** Downloads, checks and keeps a release's catalog; does nothing when it's here already. */
export async function downloadCatalog(options: DownloadOptions): Promise<void> {
  const { release } = options
  if (!releasePattern.test(release)) {
    throw new EngineError("invalid", `${release} isn't a release`)
  }
  const destination = join(options.catalogs, release)
  if (existsSync(join(destination, catalogFile))) {
    return
  }
  const base = `${options.releasesUrl}/${catalogTag(release)}`
  const manifestBytes = await fetchBytes(`${base}/${manifestFile}`, release)
  const attestationBytes = await fetchBytes(`${base}/${attestationFile}`, release)
  let attestation: unknown
  try {
    attestation = JSON.parse(attestationBytes.toString("utf8"))
  } catch {
    throw new EngineError(
      "unavailable",
      `the ${release} catalog's attestation isn't JSON`,
      "CatalogNotVerified",
    )
  }
  await options.verify(attestation, manifestBytes)
  const manifest = readManifest(manifestBytes, release)

  const folder = join(options.partial, `${release}-${randomUUID()}`)
  await mkdir(folder, { recursive: true })
  try {
    const names = Object.keys(manifest.files)
    for (let start = 0; start < names.length; start += parallelDownloads) {
      const batch = names.slice(start, start + parallelDownloads)
      await Promise.all(
        batch.map(async (name) => {
          const bytes = await fetchBytes(`${base}/${name}`, release)
          if (sha256(bytes) !== manifest.files[name]) {
            throw new EngineError(
              "unavailable",
              `${name} of the ${release} catalog doesn't match its manifest`,
              "CatalogNotVerified",
            )
          }
          await writeFile(join(folder, name), bytes)
        }),
      )
    }
    await mkdir(options.catalogs, { recursive: true })
    await rename(folder, destination)
  } catch (error) {
    // Another download of the same release may have finished first.
    if (existsSync(join(destination, catalogFile))) {
      return
    }
    throw error
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** The manifest, checked: its release is the one asked for, and it names only catalog files. */
function readManifest(bytes: Buffer, release: string): CatalogManifest {
  let manifest: CatalogManifest
  try {
    manifest = JSON.parse(bytes.toString("utf8")) as CatalogManifest
  } catch {
    throw new EngineError("unavailable", `the ${release} catalog's manifest isn't JSON`)
  }
  if (manifest.release !== release) {
    throw new EngineError(
      "unavailable",
      `the catalog published for ${release} is ${String(manifest.release)}'s`,
      "CatalogNotVerified",
    )
  }
  if (manifest.format !== catalogFormat) {
    throw new EngineError(
      "unavailable",
      `the catalog published for ${release} is in format ${String(manifest.format)}; this app reads format ${catalogFormat}`,
      "CatalogNotVerified",
    )
  }
  const files = Object.entries(manifest.files ?? {})
  if (!files.some(([name]) => name === catalogFile)) {
    throw new EngineError("unavailable", `the ${release} catalog's manifest has no ${catalogFile}`)
  }
  for (const [name, digest] of files) {
    if (!filePattern.test(name) || !/^[0-9a-f]{64}$/.test(digest)) {
      throw new EngineError(
        "unavailable",
        `the ${release} catalog's manifest names ${name}, which isn't a catalog file`,
      )
    }
  }
  return manifest
}

/** A file's bytes, refusing one larger than maxFileBytes. */
async function fetchBytes(url: string, release: string): Promise<Buffer> {
  let response: Response
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new EngineError("unavailable", `couldn't download the ${release} catalog: ${reason}`)
  }
  if (response.status === 404) {
    throw new EngineError(
      "unavailable",
      `no catalog is published for AWS Emulator ${release}`,
      "CatalogNotPublished",
    )
  }
  if (!response.ok || !response.body) {
    throw new EngineError(
      "unavailable",
      `couldn't download the ${release} catalog: ${url} answered ${response.status}`,
    )
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > maxFileBytes) {
      throw new EngineError("unavailable", `${url} is larger than any catalog file`)
    }
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex")
}
