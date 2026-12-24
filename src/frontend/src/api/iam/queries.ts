// IAM: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { type IamPrincipal, iam } from "./client"

/** IAM's query keys; other consoles refresh IAM's queries through all. */
export const iamKeys = {
  all: (where: RegionParams) => ["iam", where] as const,
  account: (where: RegionParams) => ["iam", where, "account"] as const,
  users: (where: RegionParams) => ["iam", where, "users"] as const,
  user: (where: RegionParams, user: string) => ["iam", where, "user", user] as const,
  accessKeys: (where: RegionParams, user: string) => ["iam", where, "accessKeys", user] as const,
  groups: (where: RegionParams, user: string) => ["iam", where, "groups", user] as const,
  roles: (where: RegionParams) => ["iam", where, "roles"] as const,
  role: (where: RegionParams, role: string) => ["iam", where, "role", role] as const,
  policies: (where: RegionParams, includeAwsManaged: boolean) =>
    ["iam", where, "policies", includeAwsManaged] as const,
  policy: (where: RegionParams, name: string) => ["iam", where, "policy", name] as const,
  versions: (where: RegionParams, arn: string) => ["iam", where, "versions", arn] as const,
  document: (where: RegionParams, arn: string, version: string) =>
    ["iam", where, "document", arn, version] as const,
  entities: (where: RegionParams, arn: string) => ["iam", where, "entities", arn] as const,
  attached: (where: RegionParams, principal: IamPrincipal) =>
    ["iam", where, "attached", principal.type, principal.name] as const,
  inline: (where: RegionParams, principal: IamPrincipal) =>
    ["iam", where, "inline", principal.type, principal.name] as const,
  inlineDocument: (where: RegionParams, principal: IamPrincipal, policy: string) =>
    ["iam", where, "inlineDocument", principal.type, principal.name, policy] as const,
  effective: (where: RegionParams, principal: IamPrincipal) =>
    ["iam", where, "effective", principal.type, principal.name] as const,
}

/** The account the instance runs as; it doesn't change while it runs. */
export function useIamAccountId(where: RegionParams) {
  return useQuery({
    queryKey: iamKeys.account(where),
    queryFn: () => iam.accountId(where),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useIamUsers(where: RegionParams) {
  return useQuery({ queryKey: iamKeys.users(where), queryFn: () => iam.listUsers(where) })
}

export function useIamUser(where: RegionParams, user: string) {
  return useQuery({
    queryKey: iamKeys.user(where, user),
    queryFn: () => iam.getUser(where, user),
  })
}

export function useAccessKeys(where: RegionParams, user: string) {
  return useQuery({
    queryKey: iamKeys.accessKeys(where, user),
    queryFn: () => iam.listAccessKeys(where, user),
  })
}

export function useGroupsForUser(where: RegionParams, user: string) {
  return useQuery({
    queryKey: iamKeys.groups(where, user),
    queryFn: () => iam.listGroupsForUser(where, user),
  })
}

/** Every IAM role in the instance, by name. */
export function useRoles(where: RegionParams) {
  return useQuery({ queryKey: iamKeys.roles(where), queryFn: () => iam.listRoles(where) })
}

export function useIamRole(where: RegionParams, role: string) {
  return useQuery({
    queryKey: iamKeys.role(where, role),
    queryFn: () => iam.getRole(where, role),
  })
}

/** Managed policies: this account's, plus AWS's when asked. */
export function useIamPolicies(where: RegionParams, includeAwsManaged: boolean) {
  return useQuery({
    queryKey: iamKeys.policies(where, includeAwsManaged),
    queryFn: () => iam.listPolicies(where, includeAwsManaged),
  })
}

/** A managed policy by name. */
export function useIamPolicy(where: RegionParams, name: string) {
  return useQuery({
    queryKey: iamKeys.policy(where, name),
    queryFn: () => iam.findPolicy(where, name),
  })
}

export function usePolicyVersions(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: iamKeys.versions(where, arn),
    queryFn: () => iam.listPolicyVersions(where, arn),
  })
}

export function usePolicyDocument(where: RegionParams, arn: string, version: string) {
  return useQuery({
    queryKey: iamKeys.document(where, arn, version),
    queryFn: () => iam.getPolicyDocument(where, arn, version),
  })
}

export function usePolicyEntities(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: iamKeys.entities(where, arn),
    queryFn: () => iam.listEntitiesForPolicy(where, arn),
  })
}

export function useAttachedPolicies(where: RegionParams, principal: IamPrincipal) {
  return useQuery({
    queryKey: iamKeys.attached(where, principal),
    queryFn: () => iam.listAttachedPolicies(where, principal),
  })
}

/** Every policy that applies to a user or role, with its document. */
export function useEffectivePolicies(where: RegionParams, principal: IamPrincipal) {
  return useQuery({
    queryKey: iamKeys.effective(where, principal),
    queryFn: () => iam.effectivePolicies(where, principal),
  })
}

export function useInlinePolicies(where: RegionParams, principal: IamPrincipal) {
  return useQuery({
    queryKey: iamKeys.inline(where, principal),
    queryFn: () => iam.listInlinePolicies(where, principal),
  })
}

export function useInlinePolicyDocument(
  where: RegionParams,
  principal: IamPrincipal,
  policy: string,
) {
  return useQuery({
    queryKey: iamKeys.inlineDocument(where, principal, policy),
    queryFn: () => iam.getInlinePolicy(where, principal, policy),
  })
}

export function useCreateIamUser(where: RegionParams) {
  return useChange(
    (user: { name: string; path?: string }) => iam.createUser(where, user),
    iamKeys.all(where),
  )
}

export function useDeleteIamUser(where: RegionParams) {
  return useChange(
    ({ user, removeAccess }: { user: string; removeAccess: boolean }) =>
      iam.deleteUser(where, user, removeAccess),
    iamKeys.all(where),
  )
}

/** Creates an access key; gcTime 0 drops its secret once the dialog lets go of it. */
export function useCreateAccessKey(where: RegionParams, user: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => iam.createAccessKey(where, user),
    gcTime: 0,
    onSettled: () => qc.invalidateQueries({ queryKey: iamKeys.accessKeys(where, user) }),
  })
}

export function useUpdateAccessKey(where: RegionParams, user: string) {
  return useChange(
    ({ key, status }: { key: string; status: string }) =>
      iam.updateAccessKey(where, user, key, status),
    iamKeys.all(where),
  )
}

export function useDeleteAccessKey(where: RegionParams, user: string) {
  return useChange((key: string) => iam.deleteAccessKey(where, user, key), iamKeys.all(where))
}

export function useCreateRole(where: RegionParams) {
  return useChange(
    (role: { name: string; description?: string; trustPolicy: string }) =>
      iam.createRole(where, role),
    iamKeys.all(where),
  )
}

export function useUpdateTrustPolicy(where: RegionParams, role: string) {
  return useChange(
    (trustPolicy: string) => iam.updateTrustPolicy(where, role, trustPolicy),
    iamKeys.all(where),
  )
}

export function useDeleteRole(where: RegionParams) {
  return useChange(
    ({ role, removeAccess }: { role: string; removeAccess: boolean }) =>
      iam.deleteRole(where, role, removeAccess),
    iamKeys.all(where),
  )
}

export function useCreateIamPolicy(where: RegionParams) {
  return useChange(
    (policy: { name: string; description?: string; document: string }) =>
      iam.createPolicy(where, policy),
    iamKeys.all(where),
  )
}

export function useDeleteIamPolicy(where: RegionParams) {
  return useChange(
    ({ arn, removeAll }: { arn: string; removeAll: boolean }) =>
      iam.deletePolicy(where, arn, removeAll),
    iamKeys.all(where),
  )
}

export function useCreatePolicyVersion(where: RegionParams, arn: string) {
  return useChange(
    ({ document, setAsDefault }: { document: string; setAsDefault: boolean }) =>
      iam.createPolicyVersion(where, arn, document, setAsDefault),
    iamKeys.all(where),
  )
}

export function useSetDefaultPolicyVersion(where: RegionParams, arn: string) {
  return useChange(
    (version: string) => iam.setDefaultPolicyVersion(where, arn, version),
    iamKeys.all(where),
  )
}

export function useDeletePolicyVersion(where: RegionParams, arn: string) {
  return useChange(
    (version: string) => iam.deletePolicyVersion(where, arn, version),
    iamKeys.all(where),
  )
}

export function useAttachPolicy(where: RegionParams, principal: IamPrincipal) {
  return useChange((arn: string) => iam.attachPolicy(where, principal, arn), iamKeys.all(where))
}

export function useDetachPolicy(where: RegionParams, principal: IamPrincipal) {
  return useChange((arn: string) => iam.detachPolicy(where, principal, arn), iamKeys.all(where))
}

export function usePutInlinePolicy(where: RegionParams, principal: IamPrincipal) {
  return useChange(
    ({ policy, document }: { policy: string; document: string }) =>
      iam.putInlinePolicy(where, principal, policy, document),
    iamKeys.all(where),
  )
}

export function useDeleteInlinePolicy(where: RegionParams, principal: IamPrincipal) {
  return useChange(
    (policy: string) => iam.deleteInlinePolicy(where, principal, policy),
    iamKeys.all(where),
  )
}

/** Runs the policy simulator; it changes nothing, so nothing refreshes. */
export function useSimulatePolicy(where: RegionParams, principalArn: string) {
  return useMutation({
    mutationFn: ({ actions, resource }: { actions: string[]; resource: string }) =>
      iam.simulate(where, principalArn, actions, resource),
  })
}
