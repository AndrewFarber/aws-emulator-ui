// SES: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type SesEmail, type SesIdentityDetails, type SesSuppressionReason, ses } from "./client"

const sesKeys = {
  identities: (instance: string) => ["ses", instance, "identities"] as const,
  identity: (instance: string, identity: string) =>
    ["ses", instance, "identities", identity] as const,
  account: (instance: string) => ["ses", instance, "account"] as const,
  suppressed: (instance: string) => ["ses", instance, "suppressed"] as const,
}

/** Every email identity on an instance; polls while one is still being verified. */
export function useSesIdentities(instance: string) {
  return useQuery({
    queryKey: sesKeys.identities(instance),
    queryFn: () => ses.listIdentities(instance),
    refetchInterval: (q) =>
      q.state.data?.some((i) => i.verificationStatus === "PENDING") ? 3_000 : false,
  })
}

/** One email identity; polls while its verification is pending. */
export function useSesIdentity(instance: string, identity: string) {
  return useQuery({
    queryKey: sesKeys.identity(instance, identity),
    queryFn: () => ses.getIdentity(instance, identity),
    refetchInterval: (q) => (q.state.data?.verificationStatus === "PENDING" ? 3_000 : false),
  })
}

/** Starts verifying an email address or a domain. */
export function useCreateSesIdentity(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (identity: string) => ses.createIdentity(instance, identity),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.identities(instance) }),
  })
}

/** Deletes an email identity. Only the list is refetched: its own page would only fail. */
export function useDeleteSesIdentity(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (identity: string) => ses.deleteIdentity(instance, identity),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.identities(instance), exact: true }),
  })
}

/** Adds a domain's DKIM records to its Route 53 hosted zone; resolves to the zone's name. */
export function usePublishDkimRecords(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (identity: SesIdentityDetails) => ses.publishDkimRecords(instance, identity),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["route53", instance] })
      qc.invalidateQueries({ queryKey: sesKeys.identities(instance) })
    },
  })
}

/** Sends a Simple email; resolves to its message ID. The send count changes, so the account refetches. */
export function useSendSesEmail(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (email: SesEmail) => ses.sendEmail(instance, email),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.account(instance) }),
  })
}

/** The account's sending limits and switches; polls while a production access review is pending. */
export function useSesAccount(instance: string) {
  return useQuery({
    queryKey: sesKeys.account(instance),
    queryFn: () => ses.getAccount(instance),
    refetchInterval: (q) => (q.state.data?.productionAccessReview === "PENDING" ? 1_000 : false),
  })
}

/** Asks to leave the sandbox. */
export function useRequestSesProductionAccess(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => ses.requestProductionAccess(instance),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.account(instance) }),
  })
}

/** Every address on the account's suppression list. */
export function useSesSuppressedDestinations(instance: string) {
  return useQuery({
    queryKey: sesKeys.suppressed(instance),
    queryFn: () => ses.listSuppressedDestinations(instance),
  })
}

/** Adds an address to the suppression list. */
export function usePutSesSuppressedDestination(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ email, reason }: { email: string; reason: SesSuppressionReason }) =>
      ses.putSuppressedDestination(instance, email, reason),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.suppressed(instance) }),
  })
}

/** Removes an address from the suppression list. */
export function useDeleteSesSuppressedDestination(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (email: string) => ses.deleteSuppressedDestination(instance, email),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.suppressed(instance) }),
  })
}
