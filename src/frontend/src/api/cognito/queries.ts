// Cognito: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
import { useChange } from "../queries"
import {
  cognito,
  type NewAppClient,
  type NewPasswordRequest,
  type NewPoolUser,
  type NewUserPool,
  type SignInRequest,
} from "./client"

const cognitoKeys = {
  all: (instance: string) => ["cognito", instance] as const,
  pools: (instance: string) => ["cognito", instance, "pools"] as const,
  pool: (instance: string, pool: string) => ["cognito", instance, "pool", pool] as const,
  users: (instance: string, pool: string) => ["cognito", instance, "users", pool] as const,
  groups: (instance: string, pool: string) => ["cognito", instance, "groups", pool] as const,
  members: (instance: string, pool: string, group: string) =>
    ["cognito", instance, "members", pool, group] as const,
  clients: (instance: string, pool: string) => ["cognito", instance, "clients", pool] as const,
}

/** Every user pool of the instance. */
export function useUserPools(instance: string) {
  return useQuery({
    queryKey: cognitoKeys.pools(instance),
    queryFn: () => cognito.listUserPools(instance),
  })
}

/** A user pool's details. */
export function useUserPool(instance: string, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.pool(instance, pool),
    queryFn: () => cognito.describeUserPool(instance, pool),
  })
}

/** A pool's users, or those a ListUsers filter matches; the last list stays while the next loads. */
export function usePoolUsers(instance: string, pool: string, filter?: string) {
  return useQuery({
    queryKey: [...cognitoKeys.users(instance, pool), filter ?? ""],
    queryFn: () => cognito.listUsers(instance, pool, filter),
    placeholderData: (previous) => previous,
  })
}

/** Every group in a pool. */
export function usePoolGroups(instance: string, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.groups(instance, pool),
    queryFn: () => cognito.listGroups(instance, pool),
  })
}

/** The users in one group. */
export function useGroupMembers(instance: string, pool: string, group: string) {
  return useQuery({
    queryKey: cognitoKeys.members(instance, pool, group),
    queryFn: () => cognito.listUsersInGroup(instance, pool, group),
  })
}

/** A pool's app clients, without their secrets. */
export function useAppClients(instance: string, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.clients(instance, pool),
    queryFn: () => cognito.listAppClients(instance, pool),
  })
}

/** Creates a user pool; resolves to its ID. */
export function useCreateUserPool(instance: string) {
  return useChange(
    (pool: NewUserPool) => cognito.createUserPool(instance, pool),
    cognitoKeys.all(instance),
  )
}

export function useDeleteUserPool(instance: string) {
  return useChange(
    (pool: string) => cognito.deleteUserPool(instance, pool),
    cognitoKeys.all(instance),
  )
}

export function useCreatePoolUser(instance: string, pool: string) {
  return useChange(
    (user: NewPoolUser) => cognito.createUser(instance, pool, user),
    cognitoKeys.all(instance),
  )
}

export function useConfirmPoolUser(instance: string, pool: string) {
  return useChange(
    (username: string) => cognito.confirmUser(instance, pool, username),
    cognitoKeys.all(instance),
  )
}

export function useSignOutPoolUser(instance: string, pool: string) {
  return useChange(
    (username: string) => cognito.signOutEverywhere(instance, pool, username),
    cognitoKeys.all(instance),
  )
}

export function useSetUserPassword(instance: string, pool: string) {
  return useChange(
    (change: { username: string; password: string; permanent: boolean }) =>
      cognito.setUserPassword(instance, pool, change.username, change.password, change.permanent),
    cognitoKeys.all(instance),
  )
}

export function useSetUserEnabled(instance: string, pool: string) {
  return useChange(
    (change: { username: string; enabled: boolean }) =>
      cognito.setUserEnabled(instance, pool, change.username, change.enabled),
    cognitoKeys.all(instance),
  )
}

export function useDeletePoolUser(instance: string, pool: string) {
  return useChange(
    (username: string) => cognito.deleteUser(instance, pool, username),
    cognitoKeys.all(instance),
  )
}

export function useCreatePoolGroup(instance: string, pool: string) {
  return useChange(
    (group: { name: string; description?: string }) => cognito.createGroup(instance, pool, group),
    cognitoKeys.all(instance),
  )
}

export function useDeletePoolGroup(instance: string, pool: string) {
  return useChange(
    (group: string) => cognito.deleteGroup(instance, pool, group),
    cognitoKeys.all(instance),
  )
}

export function useAddUserToGroup(instance: string, pool: string, group: string) {
  return useChange(
    (username: string) => cognito.addUserToGroup(instance, pool, group, username),
    cognitoKeys.all(instance),
  )
}

export function useRemoveUserFromGroup(instance: string, pool: string, group: string) {
  return useChange(
    (username: string) => cognito.removeUserFromGroup(instance, pool, group, username),
    cognitoKeys.all(instance),
  )
}

/** Creates an app client; resolves to its ID. */
export function useCreateAppClient(instance: string, pool: string) {
  return useChange(
    (client: NewAppClient) => cognito.createAppClient(instance, pool, client),
    cognitoKeys.all(instance),
  )
}

export function useDeleteAppClient(instance: string, pool: string) {
  return useChange(
    (clientId: string) => cognito.deleteAppClient(instance, pool, clientId),
    cognitoKeys.all(instance),
  )
}

/**
 * Signs in. A mutation, so nothing runs on its own; gcTime 0 drops the
 * outcome (tokens included) as soon as no one observes it.
 */
export function useCognitoSignIn(instance: string) {
  return useMutation({
    mutationFn: (request: SignInRequest) => cognito.signIn(instance, request),
    gcTime: 0,
  })
}

/** Answers a NEW_PASSWORD_REQUIRED challenge; like signing in, its outcome isn't kept. */
export function useCognitoNewPassword(instance: string) {
  return useMutation({
    mutationFn: (request: NewPasswordRequest) => cognito.setNewPassword(instance, request),
    gcTime: 0,
  })
}
