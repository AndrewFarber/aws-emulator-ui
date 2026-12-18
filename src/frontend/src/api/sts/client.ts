// STS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import { readIamPages } from "../iam/client"
import type { IAM, STS } from "../sdk"
import { toAssumableRole, toAssumedRole, toCallerIdentity, toTemporaryCredentials } from "./map"

/** Who the instance's calls are signed as, from GetCallerIdentity. */
export type CallerIdentity = { account: string; arn: string; userId: string }

/** A role that can be picked to assume, from IAM's ListRoles. */
export type AssumableRole = { name: string; arn: string; path: string }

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
  assumedRoleId: string
  credentials: TemporaryCredentials
}

/** What AssumeRole needs: the role, a session name, a lifetime and an optional session policy. */
export type AssumeRoleRequest = {
  roleArn: string
  sessionName: string
  durationSeconds: number
  /** A session policy document (JSON), which narrows what the session may do. */
  policy?: string
}

export const sts = {
  /** The account, ARN and user ID the instance's calls are signed as. */
  getCallerIdentity: async (instance: string): Promise<CallerIdentity> => {
    const output = await sdkCall<STS.GetCallerIdentityRequest, STS.GetCallerIdentityResponse>(
      instance,
      "sts",
      "GetCallerIdentity",
      {},
    )
    return toCallerIdentity(output)
  },

  /** Every IAM role, by name, following the list's pages. */
  listRoles: async (instance: string): Promise<AssumableRole[]> => {
    const pages = await readIamPages<IAM.ListRolesRequest, IAM.ListRolesResponse>(
      instance,
      "ListRoles",
      { MaxItems: 100 },
    )
    const roles: AssumableRole[] = pages.flatMap((page) => (page.Roles ?? []).map(toAssumableRole))
    return roles.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Starts a role session and returns its temporary credentials. */
  assumeRole: async (instance: string, request: AssumeRoleRequest): Promise<AssumedRole> => {
    const output = await sdkCall<STS.AssumeRoleRequest, STS.AssumeRoleResponse>(
      instance,
      "sts",
      "AssumeRole",
      {
        RoleArn: request.roleArn,
        RoleSessionName: request.sessionName,
        DurationSeconds: request.durationSeconds,
        ...(request.policy ? { Policy: request.policy } : {}),
      },
    )
    return toAssumedRole(output)
  },

  /** Temporary credentials for the caller itself. */
  getSessionToken: async (
    instance: string,
    durationSeconds: number,
  ): Promise<TemporaryCredentials> => {
    const output = await sdkCall<STS.GetSessionTokenRequest, STS.GetSessionTokenResponse>(
      instance,
      "sts",
      "GetSessionToken",
      { DurationSeconds: durationSeconds },
    )
    return toTemporaryCredentials(output.Credentials)
  },

  /** The account an access key ID belongs to. */
  getAccessKeyInfo: async (instance: string, accessKeyId: string): Promise<string> => {
    const output = await sdkCall<STS.GetAccessKeyInfoRequest, STS.GetAccessKeyInfoResponse>(
      instance,
      "sts",
      "GetAccessKeyInfo",
      { AccessKeyId: accessKeyId },
    )
    return output.Account ?? ""
  },

  /** The decision document an encoded authorization failure message stands for. */
  decodeAuthorizationMessage: async (instance: string, message: string): Promise<string> => {
    const output = await sdkCall<
      STS.DecodeAuthorizationMessageRequest,
      STS.DecodeAuthorizationMessageResponse
    >(instance, "sts", "DecodeAuthorizationMessage", { EncodedMessage: message })
    return output.DecodedMessage ?? ""
  },
}
