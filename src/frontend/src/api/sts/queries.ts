// STS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { type AssumeRoleRequest, sts } from "./client"

const stsKeys = {
  callerIdentity: (where: RegionParams) => ["sts", where, "caller-identity"] as const,
  roles: (where: RegionParams) => ["sts", where, "roles"] as const,
  sessions: (where: RegionParams) => ["sts", where, "sessions"] as const,
}

/** A role session started from this page, without its credentials. */
export type StartedSession = {
  role: string
  sessionName: string
  arn: string
  expiration?: string
}

/**
 * The role sessions started from this page while the app runs, newest first.
 * Nothing secret: the credentials are never kept here. Never refetched or
 * dropped, since only this page adds to it.
 */
export function useStartedSessions(where: RegionParams) {
  return useQuery({
    queryKey: stsKeys.sessions(where),
    queryFn: (): StartedSession[] => [],
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  })
}

/** Adds a session to the list useStartedSessions reads. */
export function useRecordSession(where: RegionParams) {
  const queryClient = useQueryClient()
  return (session: StartedSession) =>
    queryClient.setQueryData<StartedSession[]>(stsKeys.sessions(where), (sessions = []) => [
      session,
      ...sessions,
    ])
}

/** Who the instance's calls are signed as. */
export function useCallerIdentity(where: RegionParams) {
  return useQuery({
    queryKey: stsKeys.callerIdentity(where),
    queryFn: () => sts.getCallerIdentity(where),
  })
}

/** The IAM roles a person can pick to assume. */
export function useAssumableRoles(where: RegionParams) {
  return useQuery({
    queryKey: stsKeys.roles(where),
    queryFn: () => sts.listRoles(where),
  })
}

/**
 * Assumes a role when a person asks. A mutation with gcTime 0, so the
 * credentials never reach the query cache; the page copies them into local
 * state and resets the mutation.
 */
export function useAssumeRole(where: RegionParams) {
  return useMutation({
    mutationFn: (request: AssumeRoleRequest) => sts.assumeRole(where, request),
    gcTime: 0,
  })
}

/** Gets a session token when a person asks; kept out of the cache like useAssumeRole. */
export function useGetSessionToken(where: RegionParams) {
  return useMutation({
    mutationFn: (durationSeconds: number) => sts.getSessionToken(where, durationSeconds),
    gcTime: 0,
  })
}

/** Looks up the account an access key ID belongs to. */
export function useGetAccessKeyInfo(where: RegionParams) {
  return useMutation({
    mutationFn: (accessKeyId: string) => sts.getAccessKeyInfo(where, accessKeyId),
  })
}

/** Decodes an encoded authorization failure message. */
export function useDecodeAuthorizationMessage(where: RegionParams) {
  return useMutation({
    mutationFn: (message: string) => sts.decodeAuthorizationMessage(where, message),
    gcTime: 0,
  })
}
