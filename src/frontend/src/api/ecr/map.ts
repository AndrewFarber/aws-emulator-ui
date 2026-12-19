// ECR: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { ECR, Jsonified } from "../sdk"
import type {
  EcrImage,
  EcrLifecyclePolicy,
  EcrLifecyclePreview,
  EcrPreviewResult,
  EcrRepository,
} from "./client"

/** A repository, from DescribeRepositories; unset settings show ECR's defaults. */
export function toEcrRepository(r: Jsonified<ECR.Repository>): EcrRepository {
  return {
    name: r.repositoryName ?? "",
    arn: r.repositoryArn ?? "",
    uri: r.repositoryUri ?? "",
    tagMutability: r.imageTagMutability ?? "MUTABLE",
    exclusionFilters: (r.imageTagMutabilityExclusionFilters ?? []).map((f) => f.filter ?? ""),
    scanOnPush: r.imageScanningConfiguration?.scanOnPush ?? false,
    encryptionType: r.encryptionConfiguration?.encryptionType ?? "AES256",
    kmsKey: r.encryptionConfiguration?.kmsKey ?? undefined,
    created: r.createdAt ?? "",
  }
}

/** An image, from DescribeImages. */
export function toEcrImage(i: Jsonified<ECR.ImageDetail>): EcrImage {
  return {
    digest: i.imageDigest ?? "",
    tags: i.imageTags ?? [],
    sizeBytes: i.imageSizeInBytes ?? 0,
    pushedAt: i.imagePushedAt ?? "",
    scanStatus: i.imageScanStatus?.status ?? undefined,
  }
}

/** A repository's lifecycle policy, from GetLifecyclePolicy. */
export function lifecyclePolicy(
  output: Jsonified<ECR.GetLifecyclePolicyResponse>,
): EcrLifecyclePolicy {
  return {
    text: output.lifecyclePolicyText ?? "",
    lastEvaluated: output.lastEvaluatedAt ?? undefined,
  }
}

/** One image a lifecycle policy preview would act on. */
export function previewResult(r: Jsonified<ECR.LifecyclePolicyPreviewResult>): EcrPreviewResult {
  return {
    digest: r.imageDigest ?? "",
    tags: r.imageTags ?? [],
    pushedAt: r.imagePushedAt ?? "",
    action: r.action?.type ?? "",
    rulePriority: r.appliedRulePriority ?? 0,
  }
}

/** A lifecycle policy preview: the last page's status and summary, with every page's results. */
export function lifecyclePreview(
  output: Jsonified<ECR.GetLifecyclePolicyPreviewResponse>,
  results: EcrPreviewResult[],
): EcrLifecyclePreview {
  return {
    status: output.status ?? "",
    policyText: output.lifecyclePolicyText ?? "",
    expiringCount: output.summary?.expiringImageTotalCount ?? 0,
    results,
  }
}
