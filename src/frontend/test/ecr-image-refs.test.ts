// ECR images and repositories as the console names, copies and reads them (features/ecr/image-refs.ts).

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  encryptionLabel,
  exclusionFilters,
  imageRefs,
  imageShown,
  lifecycleRules,
  manifestSummary,
  mutabilityLabel,
  pushCommands,
  tagProblem,
  takesExclusions,
} from "../src/features/ecr/image-refs.ts"

const uri = "000000000000.dkr.ecr.us-east-1.amazonaws.com/probe/app"
const digest = "sha256:c0ccce9d6d3496a22621279d20a8858d019a34d390e2391e4d5ef09eb1156aa4"

describe("tag mutability", () => {
  test("every form reads apart, the exclusion ones included", () => {
    assert.equal(mutabilityLabel("MUTABLE"), "Mutable")
    assert.equal(mutabilityLabel("IMMUTABLE"), "Immutable")
    assert.equal(mutabilityLabel("IMMUTABLE_WITH_EXCLUSION"), "Immutable, except matching tags")
    assert.equal(mutabilityLabel("MUTABLE_WITH_EXCLUSION"), "Mutable, except matching tags")
    assert.equal(takesExclusions("IMMUTABLE_WITH_EXCLUSION"), true)
    assert.equal(takesExclusions("IMMUTABLE"), false)
  })

  test("exclusion filters, one per line, as WILDCARD", () => {
    assert.deepEqual(exclusionFilters("latest*\n\n dev-* "), [
      { filterType: "WILDCARD", filter: "latest*" },
      { filterType: "WILDCARD", filter: "dev-*" },
    ])
  })
})

test("encryption in words: ECR's keys, a named KMS key, or ECR's AWS managed key", () => {
  assert.equal(encryptionLabel("AES256", undefined), "AES-256 (ECR-managed keys)")
  assert.equal(encryptionLabel("KMS", "alias/app"), "KMS, key alias/app")
  assert.equal(encryptionLabel("KMS", undefined), "KMS, ECR's AWS managed key")
})

test("an image's references and pull commands, by tag and by digest", () => {
  assert.deepEqual(imageRefs(uri, "v1", digest), {
    byTag: `${uri}:v1`,
    byDigest: `${uri}@${digest}`,
    pullByTag: `docker pull ${uri}:v1`,
    pullByDigest: `docker pull ${uri}@${digest}`,
  })
  assert.equal(imageRefs(uri, undefined, digest).byTag, undefined)
})

describe("manifests", () => {
  test("an image manifest's config and layers, as the probe pushed one", () => {
    const text = JSON.stringify({
      schemaVersion: 2,
      mediaType: "application/vnd.oci.image.manifest.v1+json",
      config: {
        mediaType: "application/vnd.oci.image.config.v1+json",
        digest: "sha256:5804",
        size: 231,
      },
      layers: [
        { mediaType: "application/vnd.oci.image.layer.v1.tar", digest: "sha256:5f70", size: 1024 },
      ],
    })
    assert.deepEqual(manifestSummary(text), {
      mediaType: "application/vnd.oci.image.manifest.v1+json",
      config: { digest: "sha256:5804", size: 231 },
      layers: [
        { digest: "sha256:5f70", size: 1024, mediaType: "application/vnd.oci.image.layer.v1.tar" },
      ],
      platforms: [],
    })
  })

  test("an index's platforms", () => {
    const text = JSON.stringify({
      manifests: [
        { platform: { os: "linux", architecture: "amd64" } },
        { platform: { os: "linux", architecture: "arm64", variant: "v8" } },
      ],
    })
    assert.deepEqual(manifestSummary(text, "application/vnd.oci.image.index.v1+json")?.platforms, [
      "linux/amd64",
      "linux/arm64/v8",
    ])
    assert.equal(manifestSummary("not json"), undefined)
  })
})

test("the images filter: all, tagged, untagged", () => {
  assert.equal(imageShown(["v1"], "tagged"), true)
  assert.equal(imageShown([], "tagged"), false)
  assert.equal(imageShown([], "untagged"), true)
  assert.equal(imageShown(["v1"], "all"), true)
})

test("tags ECR accepts", () => {
  assert.equal(tagProblem("v1.2-rc_1"), undefined)
  assert.match(tagProblem("-bad") ?? "", /starting with/)
  assert.match(tagProblem("a".repeat(129)) ?? "", /128/)
  assert.match(tagProblem("") ?? "", /128/)
})

test("lifecycle rules read in words, by priority", () => {
  const text = JSON.stringify({
    rules: [
      {
        rulePriority: 2,
        description: "Old untagged",
        selection: {
          tagStatus: "untagged",
          countType: "sinceImagePushed",
          countUnit: "days",
          countNumber: 14,
        },
        action: { type: "expire" },
      },
      {
        rulePriority: 1,
        description: "Keep one v image",
        selection: {
          tagStatus: "tagged",
          tagPrefixList: ["v"],
          countType: "imageCountMoreThan",
          countNumber: 1,
        },
        action: { type: "expire" },
      },
    ],
  })
  assert.deepEqual(lifecycleRules(text), [
    {
      priority: 1,
      description: "Keep one v image",
      selects: "images tagged v…",
      when: "beyond the newest 1",
    },
    {
      priority: 2,
      description: "Old untagged",
      selects: "untagged images",
      when: "pushed more than 14 days ago",
    },
  ])
  assert.deepEqual(lifecycleRules("nope"), [])
})

test("the push commands quote the run folder, and log in through it", () => {
  const commands = pushCommands({
    registry: "127.0.0.1:9297",
    repository: "shop/web",
    region: "us-east-1",
    runDir: "/home/my name/.aws/emulator/9297",
  })
  assert.match(
    commands,
    /^sudo cp '\/home\/my name\/\.aws\/emulator\/9297\/ca\.pem' \/etc\/docker\/certs\.d\/127\.0\.0\.1:9297\/ca\.crt$/m,
  )
  assert.match(
    commands,
    /^AWS_CONFIG_FILE='\/home\/my name\/\.aws\/emulator\/9297\/config' AWS_SHARED_CREDENTIALS_FILE=.* \\$/m,
  )
  assert.match(commands, /^docker push 127\.0\.0\.1:9297\/shop\/web:latest$/m)
})
