// ECR's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  lifecyclePolicy,
  lifecyclePreview,
  previewResult,
  toEcrImage,
  toEcrRepository,
} from "../src/api/ecr/map.ts"
import type { ECR, Jsonified } from "../src/api/sdk.ts"

const digest = "sha256:7ee9cbb8e5f0b7fb2d5e1b7a8e3c4f5d6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d"

test("a repository keeps its settings, including a KMS key", () => {
  const repository: Jsonified<ECR.Repository> = {
    repositoryName: "web",
    repositoryArn: "arn:aws:ecr:us-east-1:000000000000:repository/web",
    repositoryUri: "000000000000.dkr.ecr.us-east-1.localhost/web",
    registryId: "000000000000",
    imageTagMutability: "IMMUTABLE",
    imageScanningConfiguration: { scanOnPush: true },
    encryptionConfiguration: { encryptionType: "KMS", kmsKey: "alias/ecr" },
    createdAt: "2026-12-01T10:00:00.000Z",
  }
  assert.deepEqual(toEcrRepository(repository), {
    name: "web",
    arn: "arn:aws:ecr:us-east-1:000000000000:repository/web",
    uri: "000000000000.dkr.ecr.us-east-1.localhost/web",
    tagMutability: "IMMUTABLE",
    exclusionFilters: [],
    scanOnPush: true,
    encryptionType: "KMS",
    kmsKey: "alias/ecr",
    created: "2026-12-01T10:00:00.000Z",
  })
})

test("a repository missing its settings shows ECR's defaults", () => {
  assert.deepEqual(toEcrRepository({}), {
    name: "",
    arn: "",
    uri: "",
    tagMutability: "MUTABLE",
    exclusionFilters: [],
    scanOnPush: false,
    encryptionType: "AES256",
    kmsKey: undefined,
    created: "",
  })
})

test("an image keeps its digest, tags, size, push time and scan status", () => {
  const image: Jsonified<ECR.ImageDetail> = {
    repositoryName: "web",
    imageDigest: digest,
    imageTags: ["latest", "v1"],
    imageSizeInBytes: 1536,
    imagePushedAt: "2026-12-02T12:00:00.000Z",
    imageScanStatus: { status: "COMPLETE" },
  }
  assert.deepEqual(toEcrImage(image), {
    digest,
    tags: ["latest", "v1"],
    sizeBytes: 1536,
    pushedAt: "2026-12-02T12:00:00.000Z",
    scanStatus: "COMPLETE",
  })
})

test("an untagged, unscanned image", () => {
  assert.deepEqual(toEcrImage({ imageDigest: digest }), {
    digest,
    tags: [],
    sizeBytes: 0,
    pushedAt: "",
    scanStatus: undefined,
  })
})

test("a lifecycle policy keeps its text and when ECR last ran it", () => {
  const output: Jsonified<ECR.GetLifecyclePolicyResponse> = {
    repositoryName: "web",
    lifecyclePolicyText: '{"rules":[]}',
    lastEvaluatedAt: "2026-12-03T00:00:00.000Z",
  }
  assert.deepEqual(lifecyclePolicy(output), {
    text: '{"rules":[]}',
    lastEvaluated: "2026-12-03T00:00:00.000Z",
  })
  assert.deepEqual(lifecyclePolicy({}), { text: "", lastEvaluated: undefined })
})

test("a preview result names the image, its action and the rule that applied", () => {
  const result: Jsonified<ECR.LifecyclePolicyPreviewResult> = {
    imageDigest: digest,
    imageTags: ["old"],
    imagePushedAt: "2026-11-01T00:00:00.000Z",
    action: { type: "EXPIRE" },
    appliedRulePriority: 1,
  }
  assert.deepEqual(previewResult(result), {
    digest,
    tags: ["old"],
    pushedAt: "2026-11-01T00:00:00.000Z",
    action: "EXPIRE",
    rulePriority: 1,
  })
  assert.deepEqual(previewResult({}), {
    digest: "",
    tags: [],
    pushedAt: "",
    action: "",
    rulePriority: 0,
  })
})

test("a preview has its status, policy and expiring count, with every page's results", () => {
  const output: Jsonified<ECR.GetLifecyclePolicyPreviewResponse> = {
    status: "COMPLETE",
    lifecyclePolicyText: '{"rules":[]}',
    summary: { expiringImageTotalCount: 2 },
  }
  const results = [previewResult({ imageDigest: digest })]
  assert.deepEqual(lifecyclePreview(output, results), {
    status: "COMPLETE",
    policyText: '{"rules":[]}',
    expiringCount: 2,
    results,
  })
  assert.deepEqual(lifecyclePreview({}, []), {
    status: "",
    policyText: "",
    expiringCount: 0,
    results: [],
  })
})

test("a repository's exclusion filters are read", () => {
  const repository = toEcrRepository({
    repositoryName: "probe/locked",
    imageTagMutability: "IMMUTABLE_WITH_EXCLUSION",
    imageTagMutabilityExclusionFilters: [{ filterType: "WILDCARD", filter: "latest*" }],
  })
  assert.deepEqual(repository.exclusionFilters, ["latest*"])
})
