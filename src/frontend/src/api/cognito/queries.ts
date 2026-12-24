// Cognito: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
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
  all: (where: RegionParams) => ["cognito", where] as const,
  pools: (where: RegionParams) => ["cognito", where, "pools"] as const,
  pool: (where: RegionParams, pool: string) => ["cognito", where, "pool", pool] as const,
  users: (where: RegionParams, pool: string) => ["cognito", where, "users", pool] as const,
  groups: (where: RegionParams, pool: string) => ["cognito", where, "groups", pool] as const,
  members: (where: RegionParams, pool: string, group: string) =>
    ["cognito", where, "members", pool, group] as const,
  clients: (where: RegionParams, pool: string) => ["cognito", where, "clients", pool] as const,
}

/** Every user pool of the instance. */
export function useUserPools(where: RegionParams) {
  return useQuery({
    queryKey: cognitoKeys.pools(where),
    queryFn: () => cognito.listUserPools(where),
  })
}

/** A user pool's details. */
export function useUserPool(where: RegionParams, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.pool(where, pool),
    queryFn: () => cognito.describeUserPool(where, pool),
  })
}

/** A pool's users, or those a ListUsers filter matches; the last list stays while the next loads. */
export function usePoolUsers(where: RegionParams, pool: string, filter?: string) {
  return useQuery({
    queryKey: [...cognitoKeys.users(where, pool), filter ?? ""],
    queryFn: () => cognito.listUsers(where, pool, filter),
    placeholderData: (previous) => previous,
  })
}

/** Every group in a pool. */
export function usePoolGroups(where: RegionParams, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.groups(where, pool),
    queryFn: () => cognito.listGroups(where, pool),
  })
}

/** The users in one group. */
export function useGroupMembers(where: RegionParams, pool: string, group: string) {
  return useQuery({
    queryKey: cognitoKeys.members(where, pool, group),
    queryFn: () => cognito.listUsersInGroup(where, pool, group),
  })
}

/** A pool's app clients, without their secrets. */
export function useAppClients(where: RegionParams, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.clients(where, pool),
    queryFn: () => cognito.listAppClients(where, pool),
  })
}

/** Creates a user pool; resolves to its ID. */
export function useCreateUserPool(where: RegionParams) {
  return useChange(
    (pool: NewUserPool) => cognito.createUserPool(where, pool),
    cognitoKeys.all(where),
  )
}

export function useDeleteUserPool(where: RegionParams) {
  return useChange((pool: string) => cognito.deleteUserPool(where, pool), cognitoKeys.all(where))
}

export function useCreatePoolUser(where: RegionParams, pool: string) {
  return useChange(
    (user: NewPoolUser) => cognito.createUser(where, pool, user),
    cognitoKeys.all(where),
  )
}

export function useConfirmPoolUser(where: RegionParams, pool: string) {
  return useChange(
    (username: string) => cognito.confirmUser(where, pool, username),
    cognitoKeys.all(where),
  )
}

export function useSignOutPoolUser(where: RegionParams, pool: string) {
  return useChange(
    (username: string) => cognito.signOutEverywhere(where, pool, username),
    cognitoKeys.all(where),
  )
}

export function useSetUserPassword(where: RegionParams, pool: string) {
  return useChange(
    (change: { username: string; password: string; permanent: boolean }) =>
      cognito.setUserPassword(where, pool, change.username, change.password, change.permanent),
    cognitoKeys.all(where),
  )
}

export function useSetUserEnabled(where: RegionParams, pool: string) {
  return useChange(
    (change: { username: string; enabled: boolean }) =>
      cognito.setUserEnabled(where, pool, change.username, change.enabled),
    cognitoKeys.all(where),
  )
}

export function useDeletePoolUser(where: RegionParams, pool: string) {
  return useChange(
    (username: string) => cognito.deleteUser(where, pool, username),
    cognitoKeys.all(where),
  )
}

export function useCreatePoolGroup(where: RegionParams, pool: string) {
  return useChange(
    (group: { name: string; description?: string }) => cognito.createGroup(where, pool, group),
    cognitoKeys.all(where),
  )
}

export function useDeletePoolGroup(where: RegionParams, pool: string) {
  return useChange(
    (group: string) => cognito.deleteGroup(where, pool, group),
    cognitoKeys.all(where),
  )
}

export function useAddUserToGroup(where: RegionParams, pool: string, group: string) {
  return useChange(
    (username: string) => cognito.addUserToGroup(where, pool, group, username),
    cognitoKeys.all(where),
  )
}

export function useRemoveUserFromGroup(where: RegionParams, pool: string, group: string) {
  return useChange(
    (username: string) => cognito.removeUserFromGroup(where, pool, group, username),
    cognitoKeys.all(where),
  )
}

/** Creates an app client; resolves to its ID. */
export function useCreateAppClient(where: RegionParams, pool: string) {
  return useChange(
    (client: NewAppClient) => cognito.createAppClient(where, pool, client),
    cognitoKeys.all(where),
  )
}

export function useDeleteAppClient(where: RegionParams, pool: string) {
  return useChange(
    (clientId: string) => cognito.deleteAppClient(where, pool, clientId),
    cognitoKeys.all(where),
  )
}

/**
 * Signs in. A mutation, so nothing runs on its own; gcTime 0 drops the
 * outcome (tokens included) as soon as no one observes it.
 */
export function useCognitoSignIn(where: RegionParams) {
  return useMutation({
    mutationFn: (request: SignInRequest) => cognito.signIn(where, request),
    gcTime: 0,
  })
}

/** Answers a NEW_PASSWORD_REQUIRED challenge; like signing in, its outcome isn't kept. */
export function useCognitoNewPassword(where: RegionParams) {
  return useMutation({
    mutationFn: (request: NewPasswordRequest) => cognito.setNewPassword(where, request),
    gcTime: 0,
  })
}
