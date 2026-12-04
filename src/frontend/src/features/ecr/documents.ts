// ECR's JSON documents: starters people can edit, and a check before sending one.

import { errorMessage } from "@/lib/format"

/** A document as the editor shows it: indented JSON. */
function pretty(document: object): string {
  return JSON.stringify(document, null, 2)
}

/** A starter lifecycle policy: expire untagged images older than 14 days. */
export const starterLifecyclePolicy = pretty({
  rules: [
    {
      rulePriority: 1,
      description: "Expire untagged images older than 14 days",
      selection: {
        tagStatus: "untagged",
        countType: "sinceImagePushed",
        countUnit: "days",
        countNumber: 14,
      },
      action: { type: "expire" },
    },
  ],
})

/** A starter repository policy: let the account's own principals pull images. */
export function starterRepositoryPolicy(account: string): string {
  return pretty({
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "AllowPull",
        Effect: "Allow",
        Principal: { AWS: `arn:aws:iam::${account}:root` },
        Action: [
          "ecr:BatchGetImage",
          "ecr:GetDownloadUrlForLayer",
          "ecr:BatchCheckLayerAvailability",
        ],
      },
    ],
  })
}

/** The account a repository belongs to, from its ARN: arn:aws:ecr:<region>:<account>:… */
export function accountOf(repositoryArn: string): string {
  return repositoryArn.split(":")[4] ?? ""
}

/** Stored JSON indented for reading; text that isn't JSON is shown as it is. */
export function prettyJson(text: string): string {
  try {
    return pretty(JSON.parse(text))
  } catch {
    return text
  }
}

/** The JSON object a document holds, or why it isn't one. */
function parseObject(text: string): { object?: object; problem?: string } {
  if (text.trim() === "") return { problem: "Enter a JSON document." }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return { problem: `Not valid JSON: ${errorMessage(err)}` }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { problem: "The document is one JSON object." }
  }
  return { object: parsed }
}

/** Why a lifecycle policy can't be sent yet, or undefined when it looks right. */
export function lifecyclePolicyProblem(text: string): string | undefined {
  const { object, problem } = parseObject(text)
  if (problem) return problem
  const rules = (object as { rules?: unknown }).rules
  if (!Array.isArray(rules) || rules.length === 0) {
    return "A lifecycle policy needs a rules list with at least one rule."
  }
  return undefined
}

/** Why a repository policy can't be sent yet, or undefined when it looks right. */
export function repositoryPolicyProblem(text: string): string | undefined {
  const { object, problem } = parseObject(text)
  if (problem) return problem
  if (!("Statement" in (object as object))) return "A repository policy needs a Statement."
  return undefined
}
