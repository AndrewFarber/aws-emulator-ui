// Downloaded catalogs (ontology rule 13): an attestation verifies only when
// Sigstore signed it for the publish-catalog workflow, about the manifest; a
// catalog is kept only when every file matches the manifest, and a failed
// download writes nothing.

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { TrustedRoot } from "@sigstore/protobuf-specs"

import { catalogManifest } from "../extract/write.ts"
import { verifyAttestation, type Workflow, workflowIdentity } from "../src/catalog/attestation.ts"
import { catalogTag } from "../src/catalog/catalog.ts"
import {
  attestationFile,
  type CatalogManifest,
  catalogPublisher,
  downloadCatalog,
  manifestFile,
} from "../src/catalog/download.ts"
import { CatalogStore } from "../src/catalog/store.ts"
import { EngineError } from "../src/errors.ts"
import { notOnWindows, tempDir } from "./fixtures/helpers.ts"

/** catalog-releases.sh runs only in publish-catalog.yml, on Linux. */
const linuxScript = notOnWindows("catalog-releases.sh runs only on Linux")

const sigstore = fileURLToPath(new URL("./testdata/sigstore/", import.meta.url))

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"))
}

/** The fixture's signer: sigstore-js's release workflow (testdata/sigstore/README.md). */
const fixtureWorkflow: Workflow = {
  repository: "sigstore/sigstore-js",
  path: ".github/workflows/release.yml",
  ref: "refs/heads/main",
}

const trustedRoot = TrustedRoot.fromJSON(readJson(join(sigstore, "trusted_root.json")))
const bundle = readJson(join(sigstore, "sigstore-bundle-5.0.1.sigstore.json"))
const artifact = readFileSync(join(sigstore, "sigstore-bundle-5.0.1.tgz"))

function notVerified(error: unknown): boolean {
  return error instanceof EngineError && error.code === "CatalogNotVerified"
}

describe("attestation", () => {
  test("the publisher is this repository's publish-catalog workflow on main", () => {
    assert.equal(
      workflowIdentity(catalogPublisher.workflow),
      "https://github.com/AndrewFarber/aws-emulator-ui/.github/workflows/publish-catalog.yml@refs/heads/main",
    )
  })

  test("a GitHub Actions attestation of the artifact verifies", () => {
    verifyAttestation(bundle, artifact, fixtureWorkflow, trustedRoot)
  })

  test("another workflow's, ref's or repository's signature is refused", () => {
    const others: Workflow[] = [
      { ...fixtureWorkflow, path: ".github/workflows/publish-catalog.yml" },
      { ...fixtureWorkflow, ref: "refs/heads/other" },
      { ...fixtureWorkflow, repository: "AndrewFarber/aws-emulator-ui" },
      // The identity is matched exactly, never as a pattern or a prefix.
      { ...fixtureWorkflow, repository: "sigstore/sigstore.js" },
      { ...fixtureWorkflow, ref: "refs/heads/mai" },
    ]
    for (const workflow of others) {
      assert.throws(
        () => verifyAttestation(bundle, artifact, workflow, trustedRoot),
        notVerified,
        workflowIdentity(workflow),
      )
    }
  })

  test("an attestation about another artifact is refused", () => {
    const tampered = Buffer.concat([artifact, Buffer.from("x")])
    assert.throws(
      () => verifyAttestation(bundle, tampered, fixtureWorkflow, trustedRoot),
      notVerified,
    )
  })

  test("a changed statement breaks the signature", () => {
    const changed = structuredClone(bundle) as { dsseEnvelope: { payload: string } }
    const statement = JSON.parse(Buffer.from(changed.dsseEnvelope.payload, "base64").toString())
    statement.subject[0].digest.sha512 = createHash("sha512").update("other").digest("hex")
    changed.dsseEnvelope.payload = Buffer.from(JSON.stringify(statement)).toString("base64")
    assert.throws(
      () => verifyAttestation(changed, artifact, fixtureWorkflow, trustedRoot),
      notVerified,
    )
  })

  test("a trusted root without Sigstore's authorities verifies nothing", () => {
    const empty = TrustedRoot.fromJSON({
      ...(readJson(join(sigstore, "trusted_root.json")) as object),
      certificateAuthorities: [],
    })
    assert.throws(() => verifyAttestation(bundle, artifact, fixtureWorkflow, empty), notVerified)
  })

  test("something that isn't a bundle is refused", () => {
    assert.throws(
      () => verifyAttestation({ hello: "world" }, artifact, fixtureWorkflow, trustedRoot),
      notVerified,
    )
  })
})

/** A published catalog, as the publish-catalog workflow lays one out. */
interface Published {
  files: Record<string, Buffer>
  /** Overrides the manifest the server sends. */
  manifest?: unknown
}

function catalogJson(release: string): Buffer {
  return Buffer.from(JSON.stringify({ release, source: "abc", services: [], resourceTypes: [] }))
}

function manifestOf(release: string, files: Record<string, Buffer>): CatalogManifest {
  const digests: Record<string, string> = {}
  for (const [name, bytes] of Object.entries(files)) {
    digests[name] = createHash("sha256").update(bytes).digest("hex")
  }
  return { release, files: digests }
}

describe("download", () => {
  /** What the test server publishes, by GitHub release tag. */
  const published = new Map<string, Published>()
  /** Files the server sends instead of the published ones, by URL path. */
  const replaced = new Map<string, Buffer>()
  let server: Server
  let releasesUrl: string

  before(async () => {
    server = createServer((request, response) => {
      const [, tag, name] = (request.url ?? "").split("/")
      const release = published.get(tag)
      let body = replaced.get(request.url ?? "")
      if (body === undefined && release !== undefined) {
        const version = tag.replace(/^catalog-/, "")
        if (name === manifestFile) {
          body = Buffer.from(JSON.stringify(release.manifest ?? manifestOf(version, release.files)))
        } else if (name === attestationFile) {
          body = Buffer.from("{}")
        } else {
          body = release.files[name]
        }
      }
      if (body === undefined) {
        response.writeHead(404).end()
      } else {
        response.writeHead(200).end(body)
      }
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const address = server.address()
    assert.ok(address && typeof address === "object")
    releasesUrl = `http://127.0.0.1:${address.port}`
  })

  after(() => {
    server.close()
  })

  function folders() {
    const appData = tempDir()
    return { catalogs: join(appData, "catalogs"), partial: join(appData, "catalog-downloads") }
  }

  const accept = async () => {}

  function publish(release: string, extra: Record<string, Buffer> = {}): Record<string, Buffer> {
    const files = {
      "catalog.json": catalogJson(release),
      "thing.json.gz": Buffer.from("model"),
      ...extra,
    }
    published.set(catalogTag(release), { files })
    return files
  }

  /** Nothing in the catalogs folder, and nothing left of a download in progress. */
  function assertNothingWritten(dirs: { catalogs: string; partial: string }) {
    for (const dir of [dirs.catalogs, dirs.partial]) {
      assert.deepEqual(existsSync(dir) ? readdirSync(dir) : [], [], dir)
    }
  }

  test("a verified catalog lands in its release's folder, and the store lists it", async () => {
    const files = publish("2.0.1")
    const dirs = folders()
    let verified: Buffer | undefined
    await downloadCatalog({
      release: "2.0.1",
      ...dirs,
      releasesUrl,
      verify: async (_attestation, manifest) => {
        verified = manifest
      },
    })
    assert.deepEqual(JSON.parse(String(verified)), manifestOf("2.0.1", files))
    for (const [name, bytes] of Object.entries(files)) {
      assert.deepEqual(readFileSync(join(dirs.catalogs, "2.0.1", name)), bytes)
    }
    assert.deepEqual(readdirSync(dirs.partial), [])

    const shipped = tempDir()
    mkdirSync(join(shipped, "2.0.2"))
    writeFileSync(join(shipped, "2.0.2", "catalog.json"), catalogJson("2.0.2"))
    const store = new CatalogStore([shipped, dirs.catalogs])
    assert.deepEqual(store.releases(), ["2.0.1", "2.0.2"])
    assert.equal(store.catalogFor("2.0.1"), "2.0.1")
    assert.equal((await store.catalog("2.0.1")).release, "2.0.1")
  })

  test("a shipped catalog, published with the extractor's manifest, downloads whole", async () => {
    const shipped = fileURLToPath(new URL("../catalogs/", import.meta.url))
    const [release] = new CatalogStore(shipped).releases().slice(-1)
    const folder = join(shipped, release)
    const files: Record<string, Buffer> = {}
    for (const name of readdirSync(folder)) {
      files[name] = readFileSync(join(folder, name))
    }
    const manifest = catalogManifest(folder)
    assert.deepEqual(manifest, manifestOf(release, files))
    published.set(catalogTag(release), { files, manifest })
    const dirs = folders()
    await downloadCatalog({ release, ...dirs, releasesUrl, verify: accept })
    assert.deepEqual(readdirSync(join(dirs.catalogs, release)).sort(), Object.keys(files).sort())
    const store = new CatalogStore(dirs.catalogs)
    const listed = await store.listServices(release)
    assert.equal(
      listed.services.length,
      (await new CatalogStore(shipped).catalog(release)).services.length,
    )
    assert.equal((await store.service(release, "s3")).id, "s3")
  })

  test("a catalog already here isn't downloaded again", async () => {
    const dirs = folders()
    mkdirSync(join(dirs.catalogs, "2.0.9"), { recursive: true })
    writeFileSync(join(dirs.catalogs, "2.0.9", "catalog.json"), catalogJson("2.0.9"))
    // Nothing is published for 2.0.9: a download would fail.
    await downloadCatalog({ release: "2.0.9", ...dirs, releasesUrl, verify: accept })
  })

  test("an attestation that doesn't verify writes nothing", async () => {
    publish("2.0.3")
    const dirs = folders()
    await assert.rejects(
      downloadCatalog({
        release: "2.0.3",
        ...dirs,
        releasesUrl,
        verify: async () => {
          throw new EngineError("unavailable", "no", "CatalogNotVerified")
        },
      }),
      notVerified,
    )
    assertNothingWritten(dirs)
  })

  test("a file that doesn't match the manifest writes nothing", async () => {
    publish("2.0.4", { "other.json.gz": Buffer.from("other") })
    replaced.set(`/${catalogTag("2.0.4")}/other.json.gz`, Buffer.from("tampered"))
    const dirs = folders()
    await assert.rejects(
      downloadCatalog({ release: "2.0.4", ...dirs, releasesUrl, verify: accept }),
      notVerified,
    )
    assertNothingWritten(dirs)
  })

  test("a manifest for another release, or naming a path, is refused", async () => {
    const files = { "catalog.json": catalogJson("2.0.5") }
    const manifests: unknown[] = [
      manifestOf("2.0.6", files),
      manifestOf("2.0.5", { ...files, "../escape.json.gz": Buffer.from("x") }),
      manifestOf("2.0.5", { ...files, "sub/thing.json.gz": Buffer.from("x") }),
      manifestOf("2.0.5", { "thing.json.gz": Buffer.from("x") }),
      "not an object",
    ]
    for (const manifest of manifests) {
      published.set(catalogTag("2.0.5"), { files, manifest })
      const dirs = folders()
      await assert.rejects(
        downloadCatalog({ release: "2.0.5", ...dirs, releasesUrl, verify: accept }),
        (error: unknown) => error instanceof EngineError && error.kind === "unavailable",
        JSON.stringify(manifest),
      )
      assertNothingWritten(dirs)
    }
  })

  test("a release with nothing published says so", async () => {
    const dirs = folders()
    await assert.rejects(
      downloadCatalog({ release: "2.0.7", ...dirs, releasesUrl, verify: accept }),
      (error: unknown) => error instanceof EngineError && error.code === "CatalogNotPublished",
    )
    assertNothingWritten(dirs)
  })

  test("a release that isn't a version is refused before any download", async () => {
    for (const release of ["../2.0.1", "2.0", "latest", "2.0.1/x"]) {
      await assert.rejects(
        downloadCatalog({ release, ...folders(), releasesUrl: "http://0.0.0.0:1", verify: accept }),
        (error: unknown) => error instanceof EngineError && error.kind === "invalid",
        release,
      )
    }
  })
})

describe("publishing", () => {
  test("the shipped catalog is the one shipped-catalog.json names, file for file", () => {
    const shipped = fileURLToPath(new URL("../catalogs/", import.meta.url))
    const reference = fileURLToPath(new URL("../shipped-catalog.json", import.meta.url))
    const manifest = JSON.parse(readFileSync(reference, "utf8")) as CatalogManifest
    assert.deepEqual(
      catalogManifest(join(shipped, manifest.release)),
      manifest,
      "run `just fetch-catalog`",
    )
  })

  /**
   * Runs scripts/catalog-releases.sh against a stand-in gh, which answers each
   * API endpoint from responses and applies its --jq filter with jq, and a
   * stand-in versions.json listing AWS's versions.
   */
  function catalogReleases(responses: Record<string, unknown>, versions: string[]): unknown {
    const dir = tempDir()
    const gh = join(dir, "gh")
    writeFileSync(
      gh,
      [
        "#!/usr/bin/env bash",
        "set -euo pipefail",
        "shift",
        'endpoint=""',
        'filter="."',
        "while [ $# -gt 0 ]; do",
        '  case "$1" in',
        "    --paginate) shift ;;",
        '    --jq) filter="$2"; shift 2 ;;',
        '    *) endpoint="$1"; shift ;;',
        "  esac",
        "done",
        'jq -e --arg e "$endpoint" \'.[$e]\' "$FAKE_GH_RESPONSES" | jq -r "$filter"',
        "",
      ].join("\n"),
    )
    chmodSync(gh, 0o755)
    const responsesFile = join(dir, "responses.json")
    writeFileSync(responsesFile, JSON.stringify(responses))
    const versionsFile = join(dir, "versions.json")
    const listed = versions.map((version) => ({
      productId: "aws-emulator",
      releaseStream: "LTS",
      version,
    }))
    writeFileSync(versionsFile, JSON.stringify({ versions: listed }))
    const script = fileURLToPath(new URL("../../../scripts/catalog-releases.sh", import.meta.url))
    const output = execFileSync("bash", [script, "owner/app"], {
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        FAKE_GH_RESPONSES: responsesFile,
        EMULATOR_VERSIONS_URL: `file://${versionsFile}`,
      },
      encoding: "utf8",
    })
    return JSON.parse(output)
  }

  /** The release src/engine/container/release.json names, and the next two after it. */
  const pinned = JSON.parse(
    readFileSync(new URL("../container/release.json", import.meta.url), "utf8"),
  ) as { release: string }
  const [major, minor, patch] = pinned.release.split(".").map(Number)
  const next = `${major}.${minor}.${patch + 1}`
  const later = `${major}.${minor}.${patch + 2}`
  const older = `${major}.${minor}.${patch - 1}`

  test("the pinned release and the newest one are planned, not those between", {
    skip: linuxScript,
  }, () => {
    const planned = catalogReleases({ "repos/owner/app/releases?per_page=100": [] }, [
      `${later}.1`,
      `${older}.1`,
      `${next}.1`,
      `${pinned.release}.1`,
      `${next}.1`,
    ])
    assert.deepEqual(planned, [
      { release: pinned.release, tag: catalogTag(pinned.release) },
      { release: later, tag: catalogTag(later) },
    ])
  })

  test("a draft is published again", {
    skip: linuxScript,
  }, () => {
    const planned = catalogReleases(
      {
        "repos/owner/app/releases?per_page=100": [
          { tag_name: catalogTag(pinned.release), draft: false },
          // An upload that failed partway leaves a draft.
          { tag_name: catalogTag(later), draft: true },
        ],
      },
      [`${next}.1`, `${later}.1`],
    )
    assert.deepEqual(planned, [{ release: later, tag: catalogTag(later) }])
  })

  test("only the pinned release is planned when AWS lists none newer", {
    skip: linuxScript,
  }, () => {
    const planned = catalogReleases({ "repos/owner/app/releases?per_page=100": [] }, [`${older}.1`])
    assert.deepEqual(planned, [{ release: pinned.release, tag: catalogTag(pinned.release) }])
  })

  test("the pinned release is planned even when AWS no longer lists it", {
    skip: linuxScript,
  }, () => {
    const planned = catalogReleases({ "repos/owner/app/releases?per_page=100": [] }, [`${next}.1`])
    assert.deepEqual(planned, [
      { release: pinned.release, tag: catalogTag(pinned.release) },
      { release: next, tag: catalogTag(next) },
    ])
  })

  test("a release published once isn't planned again", {
    skip: linuxScript,
  }, () => {
    const planned = catalogReleases(
      {
        "repos/owner/app/releases?per_page=100": [
          { tag_name: catalogTag(pinned.release), draft: false },
        ],
      },
      [`${pinned.release}.1`],
    )
    assert.deepEqual(planned, [])
  })
})
