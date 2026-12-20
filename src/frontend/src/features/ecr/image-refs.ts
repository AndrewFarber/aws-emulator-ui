// ECR images and repositories as the console names, copies and reads them:
// image references and pull commands, a manifest's parts, tag mutability in
// words, encryption in words, and the images filter. Plain functions, no
// React, so `just test-web` tests them under plain Node.

/** How a repository is encrypted, in words; a KMS repository naming no key uses ECR's own. */
export function encryptionLabel(encryptionType: string, kmsKey: string | undefined): string {
  if (encryptionType !== "KMS") return "AES-256 (ECR-managed keys)"
  return kmsKey ? `KMS, key ${kmsKey}` : "KMS, ECR's AWS managed key"
}

/** A tag mutability in words, so the "with exclusion" forms aren't read as plain ones. */
export function mutabilityLabel(mutability: string): string {
  switch (mutability) {
    case "IMMUTABLE":
      return "Immutable"
    case "IMMUTABLE_WITH_EXCLUSION":
      return "Immutable, except matching tags"
    case "MUTABLE_WITH_EXCLUSION":
      return "Mutable, except matching tags"
    default:
      return "Mutable"
  }
}

/** Whether a mutability takes exclusion filters. */
export function takesExclusions(mutability: string): boolean {
  return mutability.endsWith("_WITH_EXCLUSION")
}

/** The exclusion filters typed one per line, as ECR's WILDCARD filters. */
export function exclusionFilters(typed: string): { filterType: "WILDCARD"; filter: string }[] {
  return typed
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((filter) => ({ filterType: "WILDCARD" as const, filter }))
}

/** The ways to name one image: by tag (when it has one) and by digest, and how to pull it. */
export type ImageRefs = {
  byTag?: string
  byDigest: string
  pullByTag?: string
  pullByDigest: string
}

/** An image's references from its repository's URI, one of its tags and its digest. */
export function imageRefs(
  repositoryUri: string,
  tag: string | undefined,
  digest: string,
): ImageRefs {
  const byDigest = `${repositoryUri}@${digest}`
  const byTag = tag ? `${repositoryUri}:${tag}` : undefined
  return {
    byTag,
    byDigest,
    pullByTag: byTag ? `docker pull ${byTag}` : undefined,
    pullByDigest: `docker pull ${byDigest}`,
  }
}

/** A manifest's parts, as BatchGetImage returns its JSON. */
export type ManifestSummary = {
  mediaType: string
  config?: { digest: string; size: number }
  layers: { digest: string; size: number; mediaType: string }[]
  /** An index's images, one per platform. */
  platforms: string[]
}

/** What a manifest (or an index) holds, from its JSON; nothing when it isn't one. */
export function manifestSummary(text: string, mediaType?: string): ManifestSummary | undefined {
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(text) as Record<string, unknown>
  } catch {
    return undefined
  }
  const config = parsed.config as { digest?: string; size?: number } | undefined
  const layers = Array.isArray(parsed.layers)
    ? (parsed.layers as { digest?: string; size?: number; mediaType?: string }[])
    : []
  const manifests = Array.isArray(parsed.manifests)
    ? (parsed.manifests as {
        platform?: { os?: string; architecture?: string; variant?: string }
      }[])
    : []
  return {
    mediaType: (parsed.mediaType as string | undefined) ?? mediaType ?? "",
    config: config?.digest ? { digest: config.digest, size: config.size ?? 0 } : undefined,
    layers: layers.map((l) => ({
      digest: l.digest ?? "",
      size: l.size ?? 0,
      mediaType: l.mediaType ?? "",
    })),
    platforms: manifests.map((m) =>
      [m.platform?.os, m.platform?.architecture, m.platform?.variant].filter(Boolean).join("/"),
    ),
  }
}

/** Which images the table shows: all, those with a tag, or those without one. */
export type TagFilter = "all" | "tagged" | "untagged"

export function imageShown(tags: string[], filter: TagFilter): boolean {
  if (filter === "tagged") return tags.length > 0
  if (filter === "untagged") return tags.length === 0
  return true
}

/** A tag ECR accepts: letters, digits, _ . - , up to 128, starting with a letter, digit or _. */
export function tagProblem(tag: string): string | undefined {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(tag)) {
    return "Up to 128 letters, digits, _ . or -, starting with a letter, digit or _."
  }
  return undefined
}

/** One lifecycle rule in words: which images it selects, and when it expires them. */
export type LifecycleRuleSummary = {
  priority: number
  description: string
  selects: string
  when: string
}

type LifecycleSelection = {
  tagStatus?: string
  tagPrefixList?: string[]
  tagPatternList?: string[]
  countType?: string
  countNumber?: number
  countUnit?: string
}

/** A lifecycle policy's rules in words, by priority; none when the text isn't a policy. */
export function lifecycleRules(text: string): LifecycleRuleSummary[] {
  let parsed: {
    rules?: { rulePriority?: number; description?: string; selection?: LifecycleSelection }[]
  }
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  const rules = Array.isArray(parsed.rules) ? parsed.rules : []
  return rules
    .map((rule) => {
      const s = rule.selection ?? {}
      const tags = [...(s.tagPrefixList ?? []).map((p) => `${p}…`), ...(s.tagPatternList ?? [])]
      let selects = "any image"
      if (s.tagStatus === "untagged") selects = "untagged images"
      else if (s.tagStatus === "tagged")
        selects = `images tagged ${tags.join(" or ") || "anything"}`
      let when = ""
      if (s.countType === "imageCountMoreThan") when = `beyond the newest ${s.countNumber ?? "?"}`
      else if (s.countType === "sinceImagePushed") {
        when = `pushed more than ${s.countNumber ?? "?"} ${s.countUnit ?? "days"} ago`
      }
      return {
        priority: rule.rulePriority ?? 0,
        description: rule.description ?? "",
        selects,
        when,
      }
    })
    .sort((a, b) => a.priority - b.priority)
}
