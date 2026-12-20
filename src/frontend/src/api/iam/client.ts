// IAM: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { SourcedPolicy } from "@/api/iam/permissions"
import { arnAccount } from "../../lib/arn.ts"
import { sdkCall } from "../client"
import type { IAM, Jsonified } from "../sdk"
import {
  readablePolicyDocument,
  toAccessKey,
  toAttachedPolicy,
  toIamPolicy,
  toIamRole,
  toIamUser,
  toPolicyEntities,
  toPolicyVersion,
  toSimulationResult,
} from "./map"
import { serviceTrustPolicy } from "./policies"

/** A user, as the list and its page show it. */
export type IamUser = {
  name: string
  id: string
  arn: string
  path: string
  created?: string
}

/** A role, with its trust policy decoded and pretty-printed. */
export type IamRole = {
  name: string
  id: string
  arn: string
  path: string
  description?: string
  created?: string
  maxSessionSeconds?: number
  /** Who may assume the role: the assume-role policy document, as readable JSON. */
  trustPolicy: string
}

/** A managed policy: customer managed (this account's) or AWS managed. */
export type IamPolicy = {
  name: string
  id: string
  arn: string
  path: string
  description?: string
  defaultVersion: string
  attachmentCount: number
  /** Whether AWS manages the policy, so it can be attached but not changed. */
  awsManaged: boolean
  created?: string
  updated?: string
}

/** An access key, without its secret: AWS shows the secret only when the key is made. */
export type AccessKey = { id: string; status: string; created?: string }

/** A new access key with its secret, which can't be read again later. */
export type NewAccessKey = { id: string; secret: string }

/** A managed policy attached to a user or role. */
export type AttachedPolicy = { name: string; arn: string }

/** One version of a managed policy. */
export type PolicyVersion = { id: string; isDefault: boolean; created?: string }

/** The users, roles and groups a managed policy is attached to, by name. */
export type PolicyEntities = { users: string[]; roles: string[]; groups: string[] }

/** One action and resource the policy simulator evaluated. */
export type SimulationResult = {
  action: string
  resource: string
  /** allowed, explicitDeny or implicitDeny. */
  decision: string
  /** The IDs of the policies whose statements decided it. */
  matchedPolicies: string[]
}

/** A user or a role: who policies are attached to and put in. */
export type IamPrincipal = { type: "user" | "role"; name: string }

/** What every IAM list operation pages with. */
type IamPage = { IsTruncated?: boolean; Marker?: string }

/** The operations that differ between a user and a role. */
const principalOperations = {
  user: {
    listAttached: "ListAttachedUserPolicies",
    attach: "AttachUserPolicy",
    detach: "DetachUserPolicy",
    listInline: "ListUserPolicies",
    getInline: "GetUserPolicy",
    putInline: "PutUserPolicy",
    deleteInline: "DeleteUserPolicy",
  },
  role: {
    listAttached: "ListAttachedRolePolicies",
    attach: "AttachRolePolicy",
    detach: "DetachRolePolicy",
    listInline: "ListRolePolicies",
    getInline: "GetRolePolicy",
    putInline: "PutRolePolicy",
    deleteInline: "DeleteRolePolicy",
  },
} as const

/** The input member that names a principal, such as { UserName: "app" }. */
function principalInput(principal: IamPrincipal): { UserName: string } | { RoleName: string } {
  if (principal.type === "user") {
    return { UserName: principal.name }
  }
  return { RoleName: principal.name }
}

/** Calls an IAM list operation page by page and returns every page. */
export async function readIamPages<Input extends IamPage, Output extends IamPage>(
  instance: string,
  operation: string,
  input: Jsonified<Input>,
): Promise<Jsonified<Output>[]> {
  const pages: Jsonified<Output>[] = []
  let marker: string | undefined
  do {
    const page = await sdkCall<Input, Output>(instance, "iam", operation, {
      ...input,
      ...(marker ? { Marker: marker } : {}),
    })
    pages.push(page)
    const paging: IamPage = page
    marker = paging.IsTruncated ? paging.Marker : undefined
  } while (marker)
  return pages
}

/** Managed policies of one scope: Local (this account's) or AWS. */
async function listPoliciesInScope(instance: string, scope: "Local" | "AWS") {
  const pages = await readIamPages<IAM.ListPoliciesRequest, IAM.ListPoliciesResponse>(
    instance,
    "ListPolicies",
    { Scope: scope },
  )
  const policies = pages.flatMap((page) => page.Policies ?? [])
  return policies.map(toIamPolicy).sort((a, b) => a.name.localeCompare(b.name))
}

/** A managed policy's default version's document, as readable JSON. */
async function managedPolicyDocument(instance: string, arn: string): Promise<string> {
  const output = await sdkCall<IAM.GetPolicyRequest, IAM.GetPolicyResponse>(
    instance,
    "iam",
    "GetPolicy",
    { PolicyArn: arn },
  )
  const version = output.Policy?.DefaultVersionId
  if (!version) throw new Error(`IAM returned no default version for ${arn}`)
  return iam.getPolicyDocument(instance, arn, version)
}

/** The user GetUser returned; a missing one is an error. */
function getUserOutput(output: Jsonified<IAM.GetUserResponse>): Jsonified<IAM.User> {
  if (!output.User) {
    throw new Error("IAM returned no user")
  }
  return output.User
}

/** A role for an AWS service, as the consoles make one for Lambda, Step Functions and Scheduler. */
export type ServiceRole = {
  name: string
  /** The service principal that may assume it: "lambda.amazonaws.com". */
  service: string
  description: string
  /** What it may do: an AWS managed policy to attach, or an inline policy to put. */
  permissions: { managedPolicyArn: string } | { inlinePolicy: string; document: string }
}

export const iam = {
  /**
   * Creates a role an AWS service may assume (its trust policy names the
   * service), with its permissions attached or put; resolves to its ARN.
   */
  createServiceRole: async (instance: string, role: ServiceRole): Promise<string> => {
    const output = await iam.createRole(instance, {
      name: role.name,
      description: role.description,
      trustPolicy: serviceTrustPolicy(role.service),
    })
    const arn = output.Role?.Arn
    if (!arn) throw new Error(`IAM returned no ARN for the new role ${role.name}`)
    const principal: IamPrincipal = { type: "role", name: role.name }
    if ("managedPolicyArn" in role.permissions) {
      await iam.attachPolicy(instance, principal, role.permissions.managedPolicyArn)
    } else {
      await iam.putInlinePolicy(
        instance,
        principal,
        role.permissions.inlinePolicy,
        role.permissions.document,
      )
    }
    return arn
  },

  /** The account the instance runs as, from the calling user's ARN. */
  accountId: async (instance: string): Promise<string> => {
    const output = await sdkCall<IAM.GetUserRequest, IAM.GetUserResponse>(
      instance,
      "iam",
      "GetUser",
      {},
    )
    return arnAccount(getUserOutput(output).Arn ?? "")
  },

  /** Every user, by name. */
  listUsers: async (instance: string): Promise<IamUser[]> => {
    const pages = await readIamPages<IAM.ListUsersRequest, IAM.ListUsersResponse>(
      instance,
      "ListUsers",
      {},
    )
    const users = pages.flatMap((page) => page.Users ?? [])
    return users.map(toIamUser).sort((a, b) => a.name.localeCompare(b.name))
  },

  getUser: async (instance: string, user: string): Promise<IamUser> => {
    const output = await sdkCall<IAM.GetUserRequest, IAM.GetUserResponse>(
      instance,
      "iam",
      "GetUser",
      { UserName: user },
    )
    return toIamUser(getUserOutput(output))
  },

  /** Creates a user; no path means AWS's default, /. */
  createUser: (instance: string, user: { name: string; path?: string }) =>
    sdkCall<IAM.CreateUserRequest, IAM.CreateUserResponse>(instance, "iam", "CreateUser", {
      UserName: user.name,
      ...(user.path ? { Path: user.path } : {}),
    }),

  /**
   * Deletes a user. AWS refuses while it has access keys, policies or groups,
   * so with removeAccess this removes those first.
   */
  deleteUser: async (instance: string, user: string, removeAccess: boolean) => {
    if (removeAccess) {
      const principal: IamPrincipal = { type: "user", name: user }
      for (const key of await iam.listAccessKeys(instance, user)) {
        await iam.deleteAccessKey(instance, user, key.id)
      }
      await iam.removePolicies(instance, principal)
      for (const group of await iam.listGroupsForUser(instance, user)) {
        await sdkCall<IAM.RemoveUserFromGroupRequest, object>(
          instance,
          "iam",
          "RemoveUserFromGroup",
          { UserName: user, GroupName: group },
        )
      }
    }
    await sdkCall<IAM.DeleteUserRequest, object>(instance, "iam", "DeleteUser", { UserName: user })
  },

  /** The names of the groups a user belongs to. */
  listGroupsForUser: async (instance: string, user: string): Promise<string[]> => {
    const pages = await readIamPages<IAM.ListGroupsForUserRequest, IAM.ListGroupsForUserResponse>(
      instance,
      "ListGroupsForUser",
      { UserName: user },
    )
    const groups = pages.flatMap((page) => page.Groups ?? [])
    return groups.map((g) => g.GroupName ?? "").sort()
  },

  listAccessKeys: async (instance: string, user: string): Promise<AccessKey[]> => {
    const pages = await readIamPages<IAM.ListAccessKeysRequest, IAM.ListAccessKeysResponse>(
      instance,
      "ListAccessKeys",
      { UserName: user },
    )
    const keys = pages.flatMap((page) => page.AccessKeyMetadata ?? [])
    return keys.map(toAccessKey)
  },

  /** Creates an access key and returns its secret, which AWS shows only this once. */
  createAccessKey: async (instance: string, user: string): Promise<NewAccessKey> => {
    const output = await sdkCall<IAM.CreateAccessKeyRequest, IAM.CreateAccessKeyResponse>(
      instance,
      "iam",
      "CreateAccessKey",
      { UserName: user },
    )
    if (!output.AccessKey) {
      throw new Error("IAM returned no access key")
    }
    return {
      id: output.AccessKey.AccessKeyId ?? "",
      secret: output.AccessKey.SecretAccessKey ?? "",
    }
  },

  /** Makes an access key Active or Inactive. */
  updateAccessKey: (instance: string, user: string, key: string, status: string) =>
    sdkCall<IAM.UpdateAccessKeyRequest, object>(instance, "iam", "UpdateAccessKey", {
      UserName: user,
      AccessKeyId: key,
      Status: status as IAM.StatusType,
    }),

  deleteAccessKey: (instance: string, user: string, key: string) =>
    sdkCall<IAM.DeleteAccessKeyRequest, object>(instance, "iam", "DeleteAccessKey", {
      UserName: user,
      AccessKeyId: key,
    }),

  /** Every role, by name. */
  listRoles: async (instance: string): Promise<IamRole[]> => {
    const pages = await readIamPages<IAM.ListRolesRequest, IAM.ListRolesResponse>(
      instance,
      "ListRoles",
      {},
    )
    const roles = pages.flatMap((page) => page.Roles ?? [])
    return roles.map(toIamRole).sort((a, b) => a.name.localeCompare(b.name))
  },

  getRole: async (instance: string, role: string): Promise<IamRole> => {
    const output = await sdkCall<IAM.GetRoleRequest, IAM.GetRoleResponse>(
      instance,
      "iam",
      "GetRole",
      { RoleName: role },
    )
    if (!output.Role) {
      throw new Error(`IAM returned no role for ${role}`)
    }
    return toIamRole(output.Role)
  },

  /** Creates a role that the principals in its trust policy may assume. */
  createRole: (
    instance: string,
    role: { name: string; description?: string; trustPolicy: string },
  ) =>
    sdkCall<IAM.CreateRoleRequest, IAM.CreateRoleResponse>(instance, "iam", "CreateRole", {
      RoleName: role.name,
      AssumeRolePolicyDocument: role.trustPolicy,
      ...(role.description ? { Description: role.description } : {}),
    }),

  /** Replaces who may assume a role. */
  updateTrustPolicy: (instance: string, role: string, trustPolicy: string) =>
    sdkCall<IAM.UpdateAssumeRolePolicyRequest, object>(instance, "iam", "UpdateAssumeRolePolicy", {
      RoleName: role,
      PolicyDocument: trustPolicy,
    }),

  /**
   * Deletes a role. AWS refuses while it has policies or is in an instance
   * profile, so with removeAccess this removes those first.
   */
  deleteRole: async (instance: string, role: string, removeAccess: boolean) => {
    if (removeAccess) {
      await iam.removePolicies(instance, { type: "role", name: role })
      const pages = await readIamPages<
        IAM.ListInstanceProfilesForRoleRequest,
        IAM.ListInstanceProfilesForRoleResponse
      >(instance, "ListInstanceProfilesForRole", { RoleName: role })
      const profiles = pages.flatMap((page) => page.InstanceProfiles ?? [])
      for (const profile of profiles) {
        await sdkCall<IAM.RemoveRoleFromInstanceProfileRequest, object>(
          instance,
          "iam",
          "RemoveRoleFromInstanceProfile",
          { RoleName: role, InstanceProfileName: profile.InstanceProfileName },
        )
      }
    }
    await sdkCall<IAM.DeleteRoleRequest, object>(instance, "iam", "DeleteRole", { RoleName: role })
  },

  /** Managed policies: this account's, and AWS's too when asked. */
  listPolicies: async (instance: string, includeAwsManaged: boolean): Promise<IamPolicy[]> => {
    const local = await listPoliciesInScope(instance, "Local")
    if (!includeAwsManaged) return local
    const aws = await listPoliciesInScope(instance, "AWS")
    return [...local, ...aws]
  },

  /** A managed policy by name: this account's first, else AWS's. */
  findPolicy: async (instance: string, name: string): Promise<IamPolicy> => {
    const local = await listPoliciesInScope(instance, "Local")
    const found =
      local.find((p) => p.name === name) ??
      (await listPoliciesInScope(instance, "AWS")).find((p) => p.name === name)
    if (!found) {
      throw new Error(`No managed policy is named ${name}.`)
    }
    // GetPolicy has the description, which ListPolicies leaves out.
    const output = await sdkCall<IAM.GetPolicyRequest, IAM.GetPolicyResponse>(
      instance,
      "iam",
      "GetPolicy",
      { PolicyArn: found.arn },
    )
    if (!output.Policy) {
      throw new Error(`IAM returned no policy for ${found.arn}`)
    }
    return toIamPolicy(output.Policy)
  },

  /** Creates a customer managed policy from a JSON document. */
  createPolicy: (
    instance: string,
    policy: { name: string; description?: string; document: string },
  ) =>
    sdkCall<IAM.CreatePolicyRequest, IAM.CreatePolicyResponse>(instance, "iam", "CreatePolicy", {
      PolicyName: policy.name,
      PolicyDocument: policy.document,
      ...(policy.description ? { Description: policy.description } : {}),
    }),

  /**
   * Deletes a managed policy. AWS refuses while it's attached or has versions
   * besides the default, so with removeAll this detaches it and deletes those first.
   */
  deletePolicy: async (instance: string, arn: string, removeAll: boolean) => {
    if (removeAll) {
      const entities = await iam.listEntitiesForPolicy(instance, arn)
      for (const user of entities.users) {
        await sdkCall<IAM.DetachUserPolicyRequest, object>(instance, "iam", "DetachUserPolicy", {
          UserName: user,
          PolicyArn: arn,
        })
      }
      for (const role of entities.roles) {
        await sdkCall<IAM.DetachRolePolicyRequest, object>(instance, "iam", "DetachRolePolicy", {
          RoleName: role,
          PolicyArn: arn,
        })
      }
      for (const group of entities.groups) {
        await sdkCall<IAM.DetachGroupPolicyRequest, object>(instance, "iam", "DetachGroupPolicy", {
          GroupName: group,
          PolicyArn: arn,
        })
      }
      for (const version of await iam.listPolicyVersions(instance, arn)) {
        if (!version.isDefault) {
          await iam.deletePolicyVersion(instance, arn, version.id)
        }
      }
    }
    await sdkCall<IAM.DeletePolicyRequest, object>(instance, "iam", "DeletePolicy", {
      PolicyArn: arn,
    })
  },

  /** A managed policy's versions, newest first. */
  listPolicyVersions: async (instance: string, arn: string): Promise<PolicyVersion[]> => {
    const pages = await readIamPages<IAM.ListPolicyVersionsRequest, IAM.ListPolicyVersionsResponse>(
      instance,
      "ListPolicyVersions",
      { PolicyArn: arn },
    )
    const versions = pages.flatMap((page) => page.Versions ?? [])
    return versions.map(toPolicyVersion)
  },

  /** One version's document, as readable JSON. */
  getPolicyDocument: async (instance: string, arn: string, version: string): Promise<string> => {
    const output = await sdkCall<IAM.GetPolicyVersionRequest, IAM.GetPolicyVersionResponse>(
      instance,
      "iam",
      "GetPolicyVersion",
      { PolicyArn: arn, VersionId: version },
    )
    return readablePolicyDocument(output.PolicyVersion?.Document ?? "")
  },

  /** Adds a version to a managed policy; AWS keeps at most five. */
  createPolicyVersion: (instance: string, arn: string, document: string, setAsDefault: boolean) =>
    sdkCall<IAM.CreatePolicyVersionRequest, IAM.CreatePolicyVersionResponse>(
      instance,
      "iam",
      "CreatePolicyVersion",
      { PolicyArn: arn, PolicyDocument: document, SetAsDefault: setAsDefault },
    ),

  setDefaultPolicyVersion: (instance: string, arn: string, version: string) =>
    sdkCall<IAM.SetDefaultPolicyVersionRequest, object>(
      instance,
      "iam",
      "SetDefaultPolicyVersion",
      { PolicyArn: arn, VersionId: version },
    ),

  deletePolicyVersion: (instance: string, arn: string, version: string) =>
    sdkCall<IAM.DeletePolicyVersionRequest, object>(instance, "iam", "DeletePolicyVersion", {
      PolicyArn: arn,
      VersionId: version,
    }),

  /** Who a managed policy is attached to. */
  listEntitiesForPolicy: async (instance: string, arn: string): Promise<PolicyEntities> => {
    const pages = await readIamPages<
      IAM.ListEntitiesForPolicyRequest,
      IAM.ListEntitiesForPolicyResponse
    >(instance, "ListEntitiesForPolicy", { PolicyArn: arn })
    return toPolicyEntities(pages)
  },

  /** The managed policies attached to a user or role. */
  listAttachedPolicies: async (
    instance: string,
    principal: IamPrincipal,
  ): Promise<AttachedPolicy[]> => {
    const pages = await readIamPages<
      IAM.ListAttachedUserPoliciesRequest | IAM.ListAttachedRolePoliciesRequest,
      IAM.ListAttachedUserPoliciesResponse | IAM.ListAttachedRolePoliciesResponse
    >(instance, principalOperations[principal.type].listAttached, principalInput(principal))
    const attached = pages.flatMap((page) => page.AttachedPolicies ?? [])
    return attached.map(toAttachedPolicy)
  },

  attachPolicy: (instance: string, principal: IamPrincipal, arn: string) =>
    sdkCall<IAM.AttachUserPolicyRequest | IAM.AttachRolePolicyRequest, object>(
      instance,
      "iam",
      principalOperations[principal.type].attach,
      { ...principalInput(principal), PolicyArn: arn },
    ),

  detachPolicy: (instance: string, principal: IamPrincipal, arn: string) =>
    sdkCall<IAM.DetachUserPolicyRequest | IAM.DetachRolePolicyRequest, object>(
      instance,
      "iam",
      principalOperations[principal.type].detach,
      { ...principalInput(principal), PolicyArn: arn },
    ),

  /** The names of a user's or role's inline policies. */
  listInlinePolicies: async (instance: string, principal: IamPrincipal): Promise<string[]> => {
    const pages = await readIamPages<
      IAM.ListUserPoliciesRequest | IAM.ListRolePoliciesRequest,
      IAM.ListUserPoliciesResponse | IAM.ListRolePoliciesResponse
    >(instance, principalOperations[principal.type].listInline, principalInput(principal))
    return pages.flatMap((page) => page.PolicyNames ?? []).sort()
  },

  /** An inline policy's document, as readable JSON. */
  getInlinePolicy: async (
    instance: string,
    principal: IamPrincipal,
    policy: string,
  ): Promise<string> => {
    const output = await sdkCall<
      IAM.GetUserPolicyRequest | IAM.GetRolePolicyRequest,
      IAM.GetUserPolicyResponse | IAM.GetRolePolicyResponse
    >(instance, "iam", principalOperations[principal.type].getInline, {
      ...principalInput(principal),
      PolicyName: policy,
    })
    return readablePolicyDocument(output.PolicyDocument ?? "")
  },

  /**
   * Every policy that applies to a user or role, with its document: its inline
   * policies, its attached managed policies (their default versions), and for
   * a user, each of its groups' inline and attached policies.
   */
  effectivePolicies: async (
    instance: string,
    principal: IamPrincipal,
  ): Promise<SourcedPolicy[]> => {
    const policies: SourcedPolicy[] = []
    for (const name of await iam.listInlinePolicies(instance, principal)) {
      const document = await iam.getInlinePolicy(instance, principal, name)
      policies.push({ source: { kind: "inline", policy: name }, document })
    }
    for (const attached of await iam.listAttachedPolicies(instance, principal)) {
      const document = await managedPolicyDocument(instance, attached.arn)
      policies.push({
        source: { kind: "managed", policy: attached.name },
        document,
      })
    }
    if (principal.type !== "user") return policies
    for (const group of await iam.listGroupsForUser(instance, principal.name)) {
      const inlinePages = await readIamPages<
        IAM.ListGroupPoliciesRequest,
        IAM.ListGroupPoliciesResponse
      >(instance, "ListGroupPolicies", { GroupName: group })
      for (const name of inlinePages.flatMap((page) => page.PolicyNames ?? [])) {
        const output = await sdkCall<IAM.GetGroupPolicyRequest, IAM.GetGroupPolicyResponse>(
          instance,
          "iam",
          "GetGroupPolicy",
          { GroupName: group, PolicyName: name },
        )
        const document = readablePolicyDocument(output.PolicyDocument ?? "")
        policies.push({ source: { kind: "inline", policy: name, group }, document })
      }
      const attachedPages = await readIamPages<
        IAM.ListAttachedGroupPoliciesRequest,
        IAM.ListAttachedGroupPoliciesResponse
      >(instance, "ListAttachedGroupPolicies", { GroupName: group })
      for (const attached of attachedPages.flatMap((page) => page.AttachedPolicies ?? [])) {
        const arn = attached.PolicyArn ?? ""
        const document = await managedPolicyDocument(instance, arn)
        policies.push({
          source: { kind: "managed", policy: attached.PolicyName ?? arn, group },
          document,
        })
      }
    }
    return policies
  },

  /** Creates or replaces an inline policy. */
  putInlinePolicy: (instance: string, principal: IamPrincipal, policy: string, document: string) =>
    sdkCall<IAM.PutUserPolicyRequest | IAM.PutRolePolicyRequest, object>(
      instance,
      "iam",
      principalOperations[principal.type].putInline,
      { ...principalInput(principal), PolicyName: policy, PolicyDocument: document },
    ),

  deleteInlinePolicy: (instance: string, principal: IamPrincipal, policy: string) =>
    sdkCall<IAM.DeleteUserPolicyRequest | IAM.DeleteRolePolicyRequest, object>(
      instance,
      "iam",
      principalOperations[principal.type].deleteInline,
      { ...principalInput(principal), PolicyName: policy },
    ),

  /** Detaches every managed policy from a user or role and deletes its inline ones. */
  removePolicies: async (instance: string, principal: IamPrincipal) => {
    for (const policy of await iam.listAttachedPolicies(instance, principal)) {
      await iam.detachPolicy(instance, principal, policy.arn)
    }
    for (const policy of await iam.listInlinePolicies(instance, principal)) {
      await iam.deleteInlinePolicy(instance, principal, policy)
    }
  },

  /** Asks whether a user or role may perform actions on a resource, from its policies. */
  simulate: async (
    instance: string,
    principalArn: string,
    actions: string[],
    resource: string,
  ): Promise<SimulationResult[]> => {
    const pages = await readIamPages<
      IAM.SimulatePrincipalPolicyRequest,
      IAM.SimulatePolicyResponse
    >(instance, "SimulatePrincipalPolicy", {
      PolicySourceArn: principalArn,
      ActionNames: actions,
      ResourceArns: [resource],
    })
    const results = pages.flatMap((page) => page.EvaluationResults ?? [])
    return results.map((r) => toSimulationResult(r, resource))
  },
}
