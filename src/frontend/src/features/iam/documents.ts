// Policy documents: starters people can edit, and a check before sending one.

import { errorMessage } from "@/lib/format"

/** The policy language version every document here uses. */
const policyVersion = "2012-10-17"

/** A document as the editor shows it: indented JSON. */
function pretty(document: object): string {
  return JSON.stringify(document, null, 2)
}

/** A starter permissions policy: read objects from any S3 bucket. */
export const starterPolicy = pretty({
  Version: policyVersion,
  Statement: [{ Effect: "Allow", Action: ["s3:GetObject"], Resource: "*" }],
})

/** The AWS services a role's trust policy can name, for the "AWS service" preset. */
export const trustedServices = [
  "lambda.amazonaws.com",
  "ecs-tasks.amazonaws.com",
  "events.amazonaws.com",
] as const

export type TrustedService = (typeof trustedServices)[number]

/** A trust policy that lets an AWS service assume the role. */
export function serviceTrustPolicy(service: string): string {
  return pretty({
    Version: policyVersion,
    Statement: [{ Effect: "Allow", Principal: { Service: service }, Action: "sts:AssumeRole" }],
  })
}

/** A trust policy that lets any principal in the account assume the role. */
export function accountTrustPolicy(account: string): string {
  return pretty({
    Version: policyVersion,
    Statement: [
      {
        Effect: "Allow",
        Principal: { AWS: `arn:aws:iam::${account}:root` },
        Action: "sts:AssumeRole",
      },
    ],
  })
}

/** Why a policy document can't be sent yet, or undefined when it looks right. */
export function policyDocumentProblem(text: string): string | undefined {
  if (text.trim() === "") return "Enter a policy document."
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return `Not valid JSON: ${errorMessage(err)}`
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return "A policy document is one JSON object."
  }
  if (!("Statement" in parsed)) return "A policy document needs a Statement."
  return undefined
}
