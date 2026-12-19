// STS: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import { readablePolicyDocument } from "../iam/map.ts"
import type { IAM, Jsonified, STS } from "../sdk"
import type { AssumableRole, AssumedRole, CallerIdentity, TemporaryCredentials } from "./client"

/** Who the calls are signed as, from GetCallerIdentity. */
export function toCallerIdentity(output: Jsonified<STS.GetCallerIdentityResponse>): CallerIdentity {
  return { account: output.Account ?? "", arn: output.Arn ?? "", userId: output.UserId ?? "" }
}

/** One role of IAM's ListRoles, as the role picker shows it. */
export function toAssumableRole(role: Jsonified<IAM.Role>): AssumableRole {
  return {
    name: role.RoleName ?? "",
    arn: role.Arn ?? "",
    path: role.Path ?? "",
    maxSessionSeconds: role.MaxSessionDuration,
    trustPolicy: readablePolicyDocument(role.AssumeRolePolicyDocument ?? ""),
  }
}

/** Temporary credentials in the UI's shape; a missing set is an error. */
export function toTemporaryCredentials(
  credentials: Jsonified<STS.Credentials> | undefined,
): TemporaryCredentials {
  if (!credentials) {
    throw new Error("STS returned no credentials")
  }
  return {
    accessKeyId: credentials.AccessKeyId ?? "",
    secretAccessKey: credentials.SecretAccessKey ?? "",
    sessionToken: credentials.SessionToken ?? "",
    expiration: credentials.Expiration,
  }
}

/** A role session, from AssumeRole. */
export function toAssumedRole(output: Jsonified<STS.AssumeRoleResponse>): AssumedRole {
  return {
    arn: output.AssumedRoleUser?.Arn ?? "",
    assumedRoleId: output.AssumedRoleUser?.AssumedRoleId ?? "",
    sourceIdentity: output.SourceIdentity,
    credentials: toTemporaryCredentials(output.Credentials),
  }
}
