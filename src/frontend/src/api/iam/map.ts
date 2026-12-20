// IAM: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import { isAwsManaged } from "../../features/iam/arns.ts"
import type { IAM, Jsonified } from "../sdk"
import type {
  AccessKey,
  AttachedPolicy,
  IamPolicy,
  IamRole,
  IamUser,
  PolicyEntities,
  PolicyVersion,
  SimulationResult,
} from "./client"

/**
 * A policy document as readable JSON. IAM returns documents URL-encoded, so
 * this decodes them first; text that isn't JSON comes back as it is.
 */
export function readablePolicyDocument(document: string): string {
  let text = document
  try {
    text = decodeURIComponent(document)
  } catch {
    // Not URL-encoded after all; keep it as it is.
  }
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/** A user in the UI's shape; a missing path is AWS's default, /. */
export function toIamUser(u: Jsonified<IAM.User>): IamUser {
  return {
    name: u.UserName ?? "",
    id: u.UserId ?? "",
    arn: u.Arn ?? "",
    path: u.Path ?? "/",
    created: u.CreateDate,
  }
}

/** A role in the UI's shape, its trust policy readable. */
export function toIamRole(r: Jsonified<IAM.Role>): IamRole {
  return {
    name: r.RoleName ?? "",
    id: r.RoleId ?? "",
    arn: r.Arn ?? "",
    path: r.Path ?? "/",
    description: r.Description || undefined,
    created: r.CreateDate,
    maxSessionSeconds: r.MaxSessionDuration,
    trustPolicy: readablePolicyDocument(r.AssumeRolePolicyDocument ?? ""),
  }
}

/** A managed policy in the UI's shape; AWS's own live in the aws account of its ARN. */
export function toIamPolicy(p: Jsonified<IAM.Policy>): IamPolicy {
  const arn = p.Arn ?? ""
  return {
    name: p.PolicyName ?? "",
    id: p.PolicyId ?? "",
    arn,
    path: p.Path ?? "/",
    description: p.Description || undefined,
    defaultVersion: p.DefaultVersionId ?? "",
    attachmentCount: p.AttachmentCount ?? 0,
    awsManaged: isAwsManaged(arn),
    created: p.CreateDate,
    updated: p.UpdateDate,
  }
}

/** The account in an ARN: arn:partition:service:region:account:resource. */
export function arnAccount(arn: string): string {
  return arn.split(":")[4] ?? ""
}

/** One entry of ListAccessKeys. */
export function toAccessKey(k: Jsonified<IAM.AccessKeyMetadata>): AccessKey {
  return {
    id: k.AccessKeyId ?? "",
    status: k.Status ?? "",
    created: k.CreateDate,
  }
}

/** One entry of ListPolicyVersions. */
export function toPolicyVersion(v: Jsonified<IAM.PolicyVersion>): PolicyVersion {
  return {
    id: v.VersionId ?? "",
    isDefault: v.IsDefaultVersion ?? false,
    created: v.CreateDate,
  }
}

/** Who a managed policy is attached to, by name, from every page of ListEntitiesForPolicy. */
export function toPolicyEntities(
  pages: Jsonified<IAM.ListEntitiesForPolicyResponse>[],
): PolicyEntities {
  return {
    users: pages.flatMap((page) => (page.PolicyUsers ?? []).map((u) => u.UserName ?? "")),
    roles: pages.flatMap((page) => (page.PolicyRoles ?? []).map((r) => r.RoleName ?? "")),
    groups: pages.flatMap((page) => (page.PolicyGroups ?? []).map((g) => g.GroupName ?? "")),
  }
}

/** One entry of ListAttachedUserPolicies or ListAttachedRolePolicies. */
export function toAttachedPolicy(p: Jsonified<IAM.AttachedPolicy>): AttachedPolicy {
  return { name: p.PolicyName ?? "", arn: p.PolicyArn ?? "" }
}

/**
 * One result of SimulatePrincipalPolicy; resource is the one asked about,
 * for a result that doesn't name it.
 */
export function toSimulationResult(
  r: Jsonified<IAM.EvaluationResult>,
  resource: string,
): SimulationResult {
  return {
    action: r.EvalActionName ?? "",
    resource: r.EvalResourceName ?? resource,
    decision: r.EvalDecision ?? "",
    matchedPolicies: (r.MatchedStatements ?? []).flatMap((s) =>
      s.SourcePolicyId ? [s.SourcePolicyId] : [],
    ),
  }
}
