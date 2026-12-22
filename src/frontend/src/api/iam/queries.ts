// IAM: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useChange } from "../queries"
import { type IamPrincipal, iam } from "./client"

/** IAM's query keys; other consoles refresh IAM's queries through all. */
export const iamKeys = {
  all: (instance: string) => ["iam", instance] as const,
  account: (instance: string) => ["iam", instance, "account"] as const,
  users: (instance: string) => ["iam", instance, "users"] as const,
  user: (instance: string, user: string) => ["iam", instance, "user", user] as const,
  accessKeys: (instance: string, user: string) => ["iam", instance, "accessKeys", user] as const,
  groups: (instance: string, user: string) => ["iam", instance, "groups", user] as const,
  roles: (instance: string) => ["iam", instance, "roles"] as const,
  role: (instance: string, role: string) => ["iam", instance, "role", role] as const,
  policies: (instance: string, includeAwsManaged: boolean) =>
    ["iam", instance, "policies", includeAwsManaged] as const,
  policy: (instance: string, name: string) => ["iam", instance, "policy", name] as const,
  versions: (instance: string, arn: string) => ["iam", instance, "versions", arn] as const,
  document: (instance: string, arn: string, version: string) =>
    ["iam", instance, "document", arn, version] as const,
  entities: (instance: string, arn: string) => ["iam", instance, "entities", arn] as const,
  attached: (instance: string, principal: IamPrincipal) =>
    ["iam", instance, "attached", principal.type, principal.name] as const,
  inline: (instance: string, principal: IamPrincipal) =>
    ["iam", instance, "inline", principal.type, principal.name] as const,
  inlineDocument: (instance: string, principal: IamPrincipal, policy: string) =>
    ["iam", instance, "inlineDocument", principal.type, principal.name, policy] as const,
  effective: (instance: string, principal: IamPrincipal) =>
    ["iam", instance, "effective", principal.type, principal.name] as const,
}

/** The account the instance runs as; it doesn't change while it runs. */
export function useIamAccountId(instance: string) {
  return useQuery({
    queryKey: iamKeys.account(instance),
    queryFn: () => iam.accountId(instance),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useIamUsers(instance: string) {
  return useQuery({ queryKey: iamKeys.users(instance), queryFn: () => iam.listUsers(instance) })
}

export function useIamUser(instance: string, user: string) {
  return useQuery({
    queryKey: iamKeys.user(instance, user),
    queryFn: () => iam.getUser(instance, user),
  })
}

export function useAccessKeys(instance: string, user: string) {
  return useQuery({
    queryKey: iamKeys.accessKeys(instance, user),
    queryFn: () => iam.listAccessKeys(instance, user),
  })
}

export function useGroupsForUser(instance: string, user: string) {
  return useQuery({
    queryKey: iamKeys.groups(instance, user),
    queryFn: () => iam.listGroupsForUser(instance, user),
  })
}

/** Every IAM role in the instance, by name. */
export function useRoles(instance: string) {
  return useQuery({ queryKey: iamKeys.roles(instance), queryFn: () => iam.listRoles(instance) })
}

export function useIamRole(instance: string, role: string) {
  return useQuery({
    queryKey: iamKeys.role(instance, role),
    queryFn: () => iam.getRole(instance, role),
  })
}

/** Managed policies: this account's, plus AWS's when asked. */
export function useIamPolicies(instance: string, includeAwsManaged: boolean) {
  return useQuery({
    queryKey: iamKeys.policies(instance, includeAwsManaged),
    queryFn: () => iam.listPolicies(instance, includeAwsManaged),
  })
}

/** A managed policy by name. */
export function useIamPolicy(instance: string, name: string) {
  return useQuery({
    queryKey: iamKeys.policy(instance, name),
    queryFn: () => iam.findPolicy(instance, name),
  })
}

export function usePolicyVersions(instance: string, arn: string) {
  return useQuery({
    queryKey: iamKeys.versions(instance, arn),
    queryFn: () => iam.listPolicyVersions(instance, arn),
  })
}

export function usePolicyDocument(instance: string, arn: string, version: string) {
  return useQuery({
    queryKey: iamKeys.document(instance, arn, version),
    queryFn: () => iam.getPolicyDocument(instance, arn, version),
  })
}

export function usePolicyEntities(instance: string, arn: string) {
  return useQuery({
    queryKey: iamKeys.entities(instance, arn),
    queryFn: () => iam.listEntitiesForPolicy(instance, arn),
  })
}

export function useAttachedPolicies(instance: string, principal: IamPrincipal) {
  return useQuery({
    queryKey: iamKeys.attached(instance, principal),
    queryFn: () => iam.listAttachedPolicies(instance, principal),
  })
}

/** Every policy that applies to a user or role, with its document. */
export function useEffectivePolicies(instance: string, principal: IamPrincipal) {
  return useQuery({
    queryKey: iamKeys.effective(instance, principal),
    queryFn: () => iam.effectivePolicies(instance, principal),
  })
}

export function useInlinePolicies(instance: string, principal: IamPrincipal) {
  return useQuery({
    queryKey: iamKeys.inline(instance, principal),
    queryFn: () => iam.listInlinePolicies(instance, principal),
  })
}

export function useInlinePolicyDocument(instance: string, principal: IamPrincipal, policy: string) {
  return useQuery({
    queryKey: iamKeys.inlineDocument(instance, principal, policy),
    queryFn: () => iam.getInlinePolicy(instance, principal, policy),
  })
}

export function useCreateIamUser(instance: string) {
  return useChange(
    (user: { name: string; path?: string }) => iam.createUser(instance, user),
    iamKeys.all(instance),
  )
}

export function useDeleteIamUser(instance: string) {
  return useChange(
    ({ user, removeAccess }: { user: string; removeAccess: boolean }) =>
      iam.deleteUser(instance, user, removeAccess),
    iamKeys.all(instance),
  )
}

/** Creates an access key; gcTime 0 drops its secret once the dialog lets go of it. */
export function useCreateAccessKey(instance: string, user: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => iam.createAccessKey(instance, user),
    gcTime: 0,
    onSettled: () => qc.invalidateQueries({ queryKey: iamKeys.accessKeys(instance, user) }),
  })
}

export function useUpdateAccessKey(instance: string, user: string) {
  return useChange(
    ({ key, status }: { key: string; status: string }) =>
      iam.updateAccessKey(instance, user, key, status),
    iamKeys.all(instance),
  )
}

export function useDeleteAccessKey(instance: string, user: string) {
  return useChange((key: string) => iam.deleteAccessKey(instance, user, key), iamKeys.all(instance))
}

export function useCreateRole(instance: string) {
  return useChange(
    (role: { name: string; description?: string; trustPolicy: string }) =>
      iam.createRole(instance, role),
    iamKeys.all(instance),
  )
}

export function useUpdateTrustPolicy(instance: string, role: string) {
  return useChange(
    (trustPolicy: string) => iam.updateTrustPolicy(instance, role, trustPolicy),
    iamKeys.all(instance),
  )
}

export function useDeleteRole(instance: string) {
  return useChange(
    ({ role, removeAccess }: { role: string; removeAccess: boolean }) =>
      iam.deleteRole(instance, role, removeAccess),
    iamKeys.all(instance),
  )
}

export function useCreateIamPolicy(instance: string) {
  return useChange(
    (policy: { name: string; description?: string; document: string }) =>
      iam.createPolicy(instance, policy),
    iamKeys.all(instance),
  )
}

export function useDeleteIamPolicy(instance: string) {
  return useChange(
    ({ arn, removeAll }: { arn: string; removeAll: boolean }) =>
      iam.deletePolicy(instance, arn, removeAll),
    iamKeys.all(instance),
  )
}

export function useCreatePolicyVersion(instance: string, arn: string) {
  return useChange(
    ({ document, setAsDefault }: { document: string; setAsDefault: boolean }) =>
      iam.createPolicyVersion(instance, arn, document, setAsDefault),
    iamKeys.all(instance),
  )
}

export function useSetDefaultPolicyVersion(instance: string, arn: string) {
  return useChange(
    (version: string) => iam.setDefaultPolicyVersion(instance, arn, version),
    iamKeys.all(instance),
  )
}

export function useDeletePolicyVersion(instance: string, arn: string) {
  return useChange(
    (version: string) => iam.deletePolicyVersion(instance, arn, version),
    iamKeys.all(instance),
  )
}

export function useAttachPolicy(instance: string, principal: IamPrincipal) {
  return useChange(
    (arn: string) => iam.attachPolicy(instance, principal, arn),
    iamKeys.all(instance),
  )
}

export function useDetachPolicy(instance: string, principal: IamPrincipal) {
  return useChange(
    (arn: string) => iam.detachPolicy(instance, principal, arn),
    iamKeys.all(instance),
  )
}

export function usePutInlinePolicy(instance: string, principal: IamPrincipal) {
  return useChange(
    ({ policy, document }: { policy: string; document: string }) =>
      iam.putInlinePolicy(instance, principal, policy, document),
    iamKeys.all(instance),
  )
}

export function useDeleteInlinePolicy(instance: string, principal: IamPrincipal) {
  return useChange(
    (policy: string) => iam.deleteInlinePolicy(instance, principal, policy),
    iamKeys.all(instance),
  )
}

/** Runs the policy simulator; it changes nothing, so nothing refreshes. */
export function useSimulatePolicy(instance: string, principalArn: string) {
  return useMutation({
    mutationFn: ({ actions, resource }: { actions: string[]; resource: string }) =>
      iam.simulate(instance, principalArn, actions, resource),
  })
}
