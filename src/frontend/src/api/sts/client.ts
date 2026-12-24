// STS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { sdkCall } from "../client"
import { readIamPages } from "../iam/client"
import type { IAM, STS } from "../sdk"
import { toAssumableRole, toAssumedRole, toCallerIdentity, toTemporaryCredentials } from "./map"

/** Who the instance's calls are signed as, from GetCallerIdentity. */
export type CallerIdentity = { account: string; arn: string; userId: string }

/** A role that can be picked to assume, from IAM's ListRoles. */
export type AssumableRole = {
  name: string
  arn: string
  /** The longest session it allows, in seconds, when IAM says. */
  maxSessionSeconds?: number
  /** Its trust policy, as JSON (decoded from ListRoles' URL encoding). */
  trustPolicy: string
}

/**
 * Temporary credentials. The secret access key and session token must stay
 * in a component's local state: never in the query cache.
 */
export type TemporaryCredentials = {
  accessKeyId: string
  secretAccessKey: string
  sessionToken: string
  expiration?: string
}

/** A role session, from AssumeRole. */
export type AssumedRole = {
  arn: string
  /** The source identity STS recorded, when one was asked for. */
  sourceIdentity?: string
  credentials: TemporaryCredentials
}

/** What AssumeRole needs: the role, a session name and a lifetime; the rest is optional. */
export type AssumeRoleRequest = {
  roleArn: string
  sessionName: string
  durationSeconds: number
  /** A session policy document (JSON), which narrows what the session may do. */
  policy?: string
  /** Managed policies' ARNs, as session policies (at most 10). */
  policyArns?: string[]
  /** The external ID the role's trust policy requires. */
  externalId?: string
  /** Who is behind the session, recorded with it and kept across role chaining. */
  sourceIdentity?: string
  tags?: Pair[]
}

export const sts = {
  /** The account, ARN and user ID the instance's calls are signed as. */
  getCallerIdentity: async (where: RegionParams): Promise<CallerIdentity> => {
    const output = await sdkCall<STS.GetCallerIdentityRequest, STS.GetCallerIdentityResponse>(
      where,
      "sts",
      "GetCallerIdentity",
      {},
    )
    return toCallerIdentity(output)
  },

  /** Every IAM role, by name, following the list's pages. */
  listRoles: async (where: RegionParams): Promise<AssumableRole[]> => {
    const pages = await readIamPages<IAM.ListRolesRequest, IAM.ListRolesResponse>(
      where,
      "ListRoles",
      { MaxItems: 100 },
    )
    const roles: AssumableRole[] = pages.flatMap((page) => (page.Roles ?? []).map(toAssumableRole))
    return roles.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Starts a role session and returns its temporary credentials. */
  assumeRole: async (where: RegionParams, request: AssumeRoleRequest): Promise<AssumedRole> => {
    const output = await sdkCall<STS.AssumeRoleRequest, STS.AssumeRoleResponse>(
      where,
      "sts",
      "AssumeRole",
      {
        RoleArn: request.roleArn,
        RoleSessionName: request.sessionName,
        DurationSeconds: request.durationSeconds,
        ...(request.policy ? { Policy: request.policy } : {}),
        ...(request.policyArns?.length
          ? { PolicyArns: request.policyArns.map((arn) => ({ arn })) }
          : {}),
        ...(request.externalId ? { ExternalId: request.externalId } : {}),
        ...(request.sourceIdentity ? { SourceIdentity: request.sourceIdentity } : {}),
        ...(request.tags?.length
          ? { Tags: request.tags.map((tag) => ({ Key: tag.key.trim(), Value: tag.value })) }
          : {}),
      },
    )
    return toAssumedRole(output)
  },

  /** Temporary credentials for the caller itself. */
  getSessionToken: async (
    where: RegionParams,
    durationSeconds: number,
  ): Promise<TemporaryCredentials> => {
    const output = await sdkCall<STS.GetSessionTokenRequest, STS.GetSessionTokenResponse>(
      where,
      "sts",
      "GetSessionToken",
      { DurationSeconds: durationSeconds },
    )
    return toTemporaryCredentials(output.Credentials)
  },

  /** The account an access key ID belongs to. */
  getAccessKeyInfo: async (where: RegionParams, accessKeyId: string): Promise<string> => {
    const output = await sdkCall<STS.GetAccessKeyInfoRequest, STS.GetAccessKeyInfoResponse>(
      where,
      "sts",
      "GetAccessKeyInfo",
      { AccessKeyId: accessKeyId },
    )
    return output.Account ?? ""
  },

  /** The decision document an encoded authorization failure message stands for. */
  decodeAuthorizationMessage: async (where: RegionParams, message: string): Promise<string> => {
    const output = await sdkCall<
      STS.DecodeAuthorizationMessageRequest,
      STS.DecodeAuthorizationMessageResponse
    >(where, "sts", "DecodeAuthorizationMessage", { EncodedMessage: message })
    return output.DecodedMessage ?? ""
  },
}
