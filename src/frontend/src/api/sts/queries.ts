// STS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type AssumeRoleRequest, sts } from "./client"

const stsKeys = {
  callerIdentity: (instance: string) => ["sts", instance, "caller-identity"] as const,
  roles: (instance: string) => ["sts", instance, "roles"] as const,
  sessions: (instance: string) => ["sts", instance, "sessions"] as const,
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
export function useStartedSessions(instance: string) {
  return useQuery({
    queryKey: stsKeys.sessions(instance),
    queryFn: (): StartedSession[] => [],
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  })
}

/** Adds a session to the list useStartedSessions reads. */
export function useRecordSession(instance: string) {
  const queryClient = useQueryClient()
  return (session: StartedSession) =>
    queryClient.setQueryData<StartedSession[]>(stsKeys.sessions(instance), (sessions = []) => [
      session,
      ...sessions,
    ])
}

/** Who the instance's calls are signed as. */
export function useCallerIdentity(instance: string) {
  return useQuery({
    queryKey: stsKeys.callerIdentity(instance),
    queryFn: () => sts.getCallerIdentity(instance),
  })
}

/** The IAM roles a person can pick to assume. */
export function useAssumableRoles(instance: string) {
  return useQuery({
    queryKey: stsKeys.roles(instance),
    queryFn: () => sts.listRoles(instance),
  })
}

/**
 * Assumes a role when a person asks. A mutation with gcTime 0, so the
 * credentials never reach the query cache; the page copies them into local
 * state and resets the mutation.
 */
export function useAssumeRole(instance: string) {
  return useMutation({
    mutationFn: (request: AssumeRoleRequest) => sts.assumeRole(instance, request),
    gcTime: 0,
  })
}

/** Gets a session token when a person asks; kept out of the cache like useAssumeRole. */
export function useGetSessionToken(instance: string) {
  return useMutation({
    mutationFn: (durationSeconds: number) => sts.getSessionToken(instance, durationSeconds),
    gcTime: 0,
  })
}

/** Looks up the account an access key ID belongs to. */
export function useGetAccessKeyInfo(instance: string) {
  return useMutation({
    mutationFn: (accessKeyId: string) => sts.getAccessKeyInfo(instance, accessKeyId),
  })
}

/** Decodes an encoded authorization failure message. */
export function useDecodeAuthorizationMessage(instance: string) {
  return useMutation({
    mutationFn: (message: string) => sts.decodeAuthorizationMessage(instance, message),
    gcTime: 0,
  })
}
