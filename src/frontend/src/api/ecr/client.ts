// ECR: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { bytesToBase64, EngineError, sdkCall } from "../client"
import type { ECR, Jsonified } from "../sdk"
import {
  lifecyclePolicy,
  lifecyclePreview,
  previewResult,
  toEcrImage,
  toEcrRepository,
} from "./map"

/** Amazon ECR's service ID. */
const ecrService = "ecr"

/**
 * Whether a tag can move to another image (MUTABLE) or never (IMMUTABLE), and
 * their "with exclusion" forms, where tags matching a filter behave the other way.
 */
export const ecrTagMutabilities = [
  "MUTABLE",
  "IMMUTABLE",
  "MUTABLE_WITH_EXCLUSION",
  "IMMUTABLE_WITH_EXCLUSION",
] as const

export type EcrTagMutability = (typeof ecrTagMutabilities)[number]

/** How a repository's images are encrypted at rest: ECR-managed keys, or a KMS key. */
export const ecrEncryptionTypes = ["AES256", "KMS"] as const

export type EcrEncryptionType = (typeof ecrEncryptionTypes)[number]

/** A repository as the list and its page show it. */
export type EcrRepository = {
  name: string
  arn: string
  uri: string
  tagMutability: string
  /** The tags a "with exclusion" mutability leaves out, as wildcards. */
  exclusionFilters: string[]
  scanOnPush: boolean
  encryptionType: string
  /** Set when encryptionType is KMS and a key was named. */
  kmsKey?: string
  created: string
}

/** An image's manifest, as BatchGetImage returns it. */
export type EcrManifest = { text: string; mediaType?: string }

/** What the create form sends. kmsKey is used only with KMS, and may be left empty. */
export type EcrNewRepository = {
  name: string
  tagMutability: EcrTagMutability
  scanOnPush: boolean
  encryptionType: EcrEncryptionType
  kmsKey: string
}

/** One image in a repository: its digest, its tags (none when untagged) and its size. */
export type EcrImage = {
  digest: string
  tags: string[]
  sizeBytes: number
  pushedAt: string
  /** The scan's status, when the image was scanned. */
  scanStatus?: string
}

/** A repository's lifecycle policy. */
export type EcrLifecyclePolicy = {
  text: string
}

/** One image a lifecycle policy preview would act on. */
export type EcrPreviewResult = {
  digest: string
  tags: string[]
  pushedAt: string
  action: string
  rulePriority: number
}

/** A lifecycle policy preview: IN_PROGRESS until ECR has evaluated it, then COMPLETE (or FAILED). */
export type EcrLifecyclePreview = {
  status: string
  expiringCount: number
  results: EcrPreviewResult[]
}

/** The error codes ECR answers with when a repository has no such policy or preview. */
const ecrNotFoundCodes = [
  "LifecyclePolicyNotFoundException",
  "LifecyclePolicyPreviewNotFoundException",
  "RepositoryPolicyNotFoundException",
]

/** Whether an error only says the policy or preview asked for doesn't exist. */
function isEcrNotFound(err: unknown): boolean {
  return err instanceof EngineError && ecrNotFoundCodes.includes(err.code ?? "")
}

/** A blob's content digest, as image manifests name blobs: sha256:<hex>. */
async function sha256Digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  const hex = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("")
  return `sha256:${hex}`
}

/** One blob of an image: its bytes, digest and media type, for a manifest to reference. */
type EcrBlob = { bytes: Uint8Array<ArrayBuffer>; digest: string; mediaType: string }

/** The OCI media types of the test image's manifest, config and layer. */
const ociManifestType = "application/vnd.oci.image.manifest.v1+json"
const ociConfigType = "application/vnd.oci.image.config.v1+json"
const ociLayerType = "application/vnd.oci.image.layer.v1.tar"

/**
 * The test image's blobs: one layer, an empty tar archive (two 512-byte blocks
 * of zeros), and a config naming it. The config carries the push time, so each
 * push is a new image and a tag pushed again moves to it.
 */
async function ecrTestImageBlobs(): Promise<{ config: EcrBlob; layer: EcrBlob }> {
  const layerBytes = new Uint8Array(1024)
  const layerDigest = await sha256Digest(layerBytes)
  const config = {
    created: new Date().toISOString(),
    architecture: "amd64",
    os: "linux",
    config: {},
    rootfs: { type: "layers", diff_ids: [layerDigest] },
    history: [{ created_by: "AWS Emulator UI: a test image pushed through the ECR API" }],
  }
  const configBytes = new TextEncoder().encode(JSON.stringify(config))
  return {
    config: {
      bytes: configBytes,
      digest: await sha256Digest(configBytes),
      mediaType: ociConfigType,
    },
    layer: { bytes: layerBytes, digest: layerDigest, mediaType: ociLayerType },
  }
}

export const ecr = {
  /** Every repository, following NextToken. */
  listRepositories: async (where: RegionParams): Promise<EcrRepository[]> => {
    const repositories: EcrRepository[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        ECR.DescribeRepositoriesRequest,
        ECR.DescribeRepositoriesResponse
      >(where, ecrService, "DescribeRepositories", {
        maxResults: 1000,
        ...(token ? { nextToken: token } : {}),
      })
      repositories.push(...(output.repositories ?? []).map(toEcrRepository))
      token = output.nextToken ?? undefined
    } while (token)
    return repositories
  },

  /** One repository, by name. */
  getRepository: async (where: RegionParams, repository: string): Promise<EcrRepository> => {
    const output = await sdkCall<ECR.DescribeRepositoriesRequest, ECR.DescribeRepositoriesResponse>(
      where,
      ecrService,
      "DescribeRepositories",
      { repositoryNames: [repository] },
    )
    const found = output.repositories?.[0]
    if (!found) {
      throw new Error(`No repository named ${repository}`)
    }
    return toEcrRepository(found)
  },

  /** Creates a repository. */
  createRepository: (where: RegionParams, repository: EcrNewRepository) => {
    const kms = repository.encryptionType === "KMS"
    const kmsKey = repository.kmsKey.trim()
    return sdkCall<ECR.CreateRepositoryRequest, ECR.CreateRepositoryResponse>(
      where,
      ecrService,
      "CreateRepository",
      {
        repositoryName: repository.name,
        imageTagMutability: repository.tagMutability,
        imageScanningConfiguration: { scanOnPush: repository.scanOnPush },
        encryptionConfiguration: {
          encryptionType: repository.encryptionType,
          ...(kms && kmsKey ? { kmsKey: kmsKey } : {}),
        },
      },
    )
  },

  /** An image's manifest, by digest. */
  getManifest: async (
    where: RegionParams,
    repository: string,
    digest: string,
  ): Promise<EcrManifest> => {
    const output = await sdkCall<ECR.BatchGetImageRequest, ECR.BatchGetImageResponse>(
      where,
      ecrService,
      "BatchGetImage",
      { repositoryName: repository, imageIds: [{ imageDigest: digest }] },
    )
    const image = output.images?.[0]
    if (!image?.imageManifest) {
      const failure = output.failures?.[0]
      throw new Error(failure?.failureReason ?? "ECR returned no manifest for the image")
    }
    return { text: image.imageManifest, mediaType: image.imageManifestMediaType ?? undefined }
  },

  /** Adds a tag to an image without Docker: its manifest put again under the tag. */
  addTag: async (where: RegionParams, repository: string, digest: string, tag: string) => {
    const manifest = await ecr.getManifest(where, repository, digest)
    return sdkCall<ECR.PutImageRequest, ECR.PutImageResponse>(where, ecrService, "PutImage", {
      repositoryName: repository,
      imageManifest: manifest.text,
      ...(manifest.mediaType ? { imageManifestMediaType: manifest.mediaType } : {}),
      imageTag: tag,
    })
  },

  /** Removes one tag; the image stays, untagged if it was its only tag. */
  removeTag: async (where: RegionParams, repository: string, tag: string) => {
    const output = await sdkCall<ECR.BatchDeleteImageRequest, ECR.BatchDeleteImageResponse>(
      where,
      ecrService,
      "BatchDeleteImage",
      { repositoryName: repository, imageIds: [{ imageTag: tag }] },
    )
    const failure = output.failures?.[0]
    if (failure) {
      throw new Error(failure.failureReason ?? failure.failureCode ?? "The tag wasn't removed")
    }
  },

  /** Deletes several images, by digest, every tag on them; up to 100 a call. */
  deleteImages: async (where: RegionParams, repository: string, digests: string[]) => {
    for (let start = 0; start < digests.length; start += 100) {
      const output = await sdkCall<ECR.BatchDeleteImageRequest, ECR.BatchDeleteImageResponse>(
        where,
        ecrService,
        "BatchDeleteImage",
        {
          repositoryName: repository,
          imageIds: digests.slice(start, start + 100).map((imageDigest) => ({ imageDigest })),
        },
      )
      const failure = output.failures?.[0]
      if (failure) {
        throw new Error(failure.failureReason ?? failure.failureCode ?? "An image wasn't deleted")
      }
    }
  },

  /** Changes whether tags may move, with exclusion filters for the "with exclusion" forms. */
  setTagMutability: (
    where: RegionParams,
    repository: string,
    mutability: string,
    filters: { filterType: "WILDCARD"; filter: string }[],
  ) =>
    sdkCall<ECR.PutImageTagMutabilityRequest, ECR.PutImageTagMutabilityResponse>(
      where,
      ecrService,
      "PutImageTagMutability",
      {
        repositoryName: repository,
        imageTagMutability: mutability as ECR.ImageTagMutability,
        ...(filters.length > 0 ? { imageTagMutabilityExclusionFilters: filters } : {}),
      },
    ),

  setScanOnPush: (where: RegionParams, repository: string, scanOnPush: boolean) =>
    sdkCall<ECR.PutImageScanningConfigurationRequest, ECR.PutImageScanningConfigurationResponse>(
      where,
      ecrService,
      "PutImageScanningConfiguration",
      {
        repositoryName: repository,
        imageScanningConfiguration: { scanOnPush },
      },
    ),

  /** A repository's tags, by its ARN. */
  listTags: async (where: RegionParams, arn: string): Promise<Pair[]> => {
    const output = await sdkCall<ECR.ListTagsForResourceRequest, ECR.ListTagsForResourceResponse>(
      where,
      ecrService,
      "ListTagsForResource",
      { resourceArn: arn },
    )
    return (output.tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
  },

  /** Replaces a repository's tags: removes the keys that went, then sets the rest. */
  saveTags: async (where: RegionParams, arn: string, saved: Pair[], next: Pair[]) => {
    const kept = new Set(next.map((t) => t.key.trim()))
    const removed = saved.map((t) => t.key).filter((k) => !kept.has(k))
    if (removed.length > 0) {
      await sdkCall<ECR.UntagResourceRequest, object>(where, ecrService, "UntagResource", {
        resourceArn: arn,
        tagKeys: removed,
      })
    }
    if (next.length > 0) {
      await sdkCall<ECR.TagResourceRequest, object>(where, ecrService, "TagResource", {
        resourceArn: arn,
        tags: next.map((t) => ({ Key: t.key.trim(), Value: t.value })),
      })
    }
  },

  /** Deletes a repository; with force, its images too (ECR refuses one with images otherwise). */
  deleteRepository: (where: RegionParams, repository: string, force: boolean) =>
    sdkCall<ECR.DeleteRepositoryRequest, ECR.DeleteRepositoryResponse>(
      where,
      ecrService,
      "DeleteRepository",
      { repositoryName: repository, force: force },
    ),

  /** Every image in a repository, following NextToken. */
  listImages: async (where: RegionParams, repository: string): Promise<EcrImage[]> => {
    const images: EcrImage[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<ECR.DescribeImagesRequest, ECR.DescribeImagesResponse>(
        where,
        ecrService,
        "DescribeImages",
        {
          repositoryName: repository,
          maxResults: 1000,
          ...(token ? { nextToken: token } : {}),
        },
      )
      images.push(...(output.imageDetails ?? []).map(toEcrImage))
      token = output.nextToken ?? undefined
    } while (token)
    return images
  },

  /**
   * Deletes one image, by digest, with every tag on it. BatchDeleteImage reports
   * a failure in its output rather than failing, so a failure is thrown here.
   */
  deleteImage: async (where: RegionParams, repository: string, digest: string) => {
    const output = await sdkCall<ECR.BatchDeleteImageRequest, ECR.BatchDeleteImageResponse>(
      where,
      ecrService,
      "BatchDeleteImage",
      { repositoryName: repository, imageIds: [{ imageDigest: digest }] },
    )
    const failure = output.failures?.[0]
    if (failure) {
      throw new Error(failure.failureReason ?? failure.failureCode ?? "The image wasn't deleted")
    }
  },

  /**
   * Pushes a tiny test image through ECR's own API, as Docker would but
   * without it: each blob that the repository doesn't hold yet goes up through
   * InitiateLayerUpload, UploadLayerPart and CompleteLayerUpload, then PutImage
   * stores a manifest referencing them under the tag.
   */
  pushTestImage: async (where: RegionParams, repository: string, tag: string) => {
    const { config, layer } = await ecrTestImageBlobs()
    const blobs = [config, layer]
    const check = await sdkCall<
      ECR.BatchCheckLayerAvailabilityRequest,
      ECR.BatchCheckLayerAvailabilityResponse
    >(where, ecrService, "BatchCheckLayerAvailability", {
      repositoryName: repository,
      layerDigests: blobs.map((blob) => blob.digest),
    })
    const held = (check.layers ?? [])
      .filter((l) => l.layerAvailability === "AVAILABLE")
      .map((l) => l.layerDigest)
    for (const blob of blobs) {
      if (held.includes(blob.digest)) continue
      await uploadEcrBlob(where, repository, blob)
    }
    const manifest = {
      schemaVersion: 2,
      mediaType: ociManifestType,
      config: { mediaType: config.mediaType, digest: config.digest, size: config.bytes.length },
      layers: [{ mediaType: layer.mediaType, digest: layer.digest, size: layer.bytes.length }],
    }
    return sdkCall<ECR.PutImageRequest, ECR.PutImageResponse>(where, ecrService, "PutImage", {
      repositoryName: repository,
      imageManifest: JSON.stringify(manifest),
      imageManifestMediaType: ociManifestType,
      imageTag: tag,
    })
  },

  /** A repository's lifecycle policy, or null when it has none. */
  getLifecyclePolicy: async (
    where: RegionParams,
    repository: string,
  ): Promise<EcrLifecyclePolicy | null> => {
    try {
      const output = await sdkCall<ECR.GetLifecyclePolicyRequest, ECR.GetLifecyclePolicyResponse>(
        where,
        ecrService,
        "GetLifecyclePolicy",
        { repositoryName: repository },
      )
      return lifecyclePolicy(output)
    } catch (err) {
      if (isEcrNotFound(err)) return null
      throw err
    }
  },

  /** Creates or replaces a repository's lifecycle policy. */
  putLifecyclePolicy: (where: RegionParams, repository: string, text: string) =>
    sdkCall<ECR.PutLifecyclePolicyRequest, ECR.PutLifecyclePolicyResponse>(
      where,
      ecrService,
      "PutLifecyclePolicy",
      { repositoryName: repository, lifecyclePolicyText: text },
    ),

  /** Removes a repository's lifecycle policy; its images stay. */
  deleteLifecyclePolicy: (where: RegionParams, repository: string) =>
    sdkCall<ECR.DeleteLifecyclePolicyRequest, ECR.DeleteLifecyclePolicyResponse>(
      where,
      ecrService,
      "DeleteLifecyclePolicy",
      { repositoryName: repository },
    ),

  /** Starts a preview of what a lifecycle policy would expire now; it deletes nothing. */
  startLifecyclePreview: (where: RegionParams, repository: string, text: string) =>
    sdkCall<ECR.StartLifecyclePolicyPreviewRequest, ECR.StartLifecyclePolicyPreviewResponse>(
      where,
      ecrService,
      "StartLifecyclePolicyPreview",
      { repositoryName: repository, lifecyclePolicyText: text },
    ),

  /** The repository's latest lifecycle policy preview, or null when none was started. */
  getLifecyclePreview: async (
    where: RegionParams,
    repository: string,
  ): Promise<EcrLifecyclePreview | null> => {
    const results: EcrPreviewResult[] = []
    let token: string | undefined
    let output: Jsonified<ECR.GetLifecyclePolicyPreviewResponse>
    try {
      do {
        output = await sdkCall<
          ECR.GetLifecyclePolicyPreviewRequest,
          ECR.GetLifecyclePolicyPreviewResponse
        >(where, ecrService, "GetLifecyclePolicyPreview", {
          repositoryName: repository,
          ...(token ? { nextToken: token } : {}),
        })
        for (const r of output.previewResults ?? []) results.push(previewResult(r))
        token = output.nextToken ?? undefined
      } while (token)
    } catch (err) {
      if (isEcrNotFound(err)) return null
      throw err
    }
    return lifecyclePreview(output, results)
  },

  /** A repository's policy document, or null when it has none. */
  getRepositoryPolicy: async (where: RegionParams, repository: string): Promise<string | null> => {
    try {
      const output = await sdkCall<ECR.GetRepositoryPolicyRequest, ECR.GetRepositoryPolicyResponse>(
        where,
        ecrService,
        "GetRepositoryPolicy",
        { repositoryName: repository },
      )
      return output.policyText ?? ""
    } catch (err) {
      if (isEcrNotFound(err)) return null
      throw err
    }
  },

  /** Creates or replaces a repository's policy. */
  setRepositoryPolicy: (where: RegionParams, repository: string, text: string) =>
    sdkCall<ECR.SetRepositoryPolicyRequest, ECR.SetRepositoryPolicyResponse>(
      where,
      ecrService,
      "SetRepositoryPolicy",
      { repositoryName: repository, policyText: text },
    ),

  /** Removes a repository's policy. */
  deleteRepositoryPolicy: (where: RegionParams, repository: string) =>
    sdkCall<ECR.DeleteRepositoryPolicyRequest, ECR.DeleteRepositoryPolicyResponse>(
      where,
      ecrService,
      "DeleteRepositoryPolicy",
      { repositoryName: repository },
    ),
}

/** Uploads one blob in a single part, as a layer upload; ECR checks its digest. */
async function uploadEcrBlob(where: RegionParams, repository: string, blob: EcrBlob) {
  const upload = await sdkCall<ECR.InitiateLayerUploadRequest, ECR.InitiateLayerUploadResponse>(
    where,
    ecrService,
    "InitiateLayerUpload",
    { repositoryName: repository },
  )
  const uploadId = upload.uploadId
  if (!uploadId) {
    throw new Error(`ECR started no layer upload in repository ${repository}`)
  }
  await sdkCall<ECR.UploadLayerPartRequest, ECR.UploadLayerPartResponse>(
    where,
    ecrService,
    "UploadLayerPart",
    {
      repositoryName: repository,
      uploadId: uploadId,
      partFirstByte: 0,
      partLastByte: blob.bytes.length - 1,
      layerPartBlob: bytesToBase64(blob.bytes.buffer),
    },
  )
  await sdkCall<ECR.CompleteLayerUploadRequest, ECR.CompleteLayerUploadResponse>(
    where,
    ecrService,
    "CompleteLayerUpload",
    { repositoryName: repository, uploadId: uploadId, layerDigests: [blob.digest] },
  )
}
