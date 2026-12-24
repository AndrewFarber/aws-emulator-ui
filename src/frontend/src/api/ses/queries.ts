// SES: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { route53Keys } from "../route53/queries"
import {
  type SesEmail,
  type SesIdentityDetails,
  type SesSuppressionReason,
  type SesTemplate,
  ses,
} from "./client"

const sesKeys = {
  all: (where: RegionParams) => ["ses", where] as const,
  identities: (where: RegionParams) => ["ses", where, "identities"] as const,
  identity: (where: RegionParams, identity: string) =>
    ["ses", where, "identities", identity] as const,
  account: (where: RegionParams) => ["ses", where, "account"] as const,
  suppressed: (where: RegionParams) => ["ses", where, "suppressed"] as const,
  templates: (where: RegionParams) => ["ses", where, "templates"] as const,
  template: (where: RegionParams, name: string) => ["ses", where, "template", name] as const,
  configurationSets: (where: RegionParams) => ["ses", where, "configuration-sets"] as const,
}

/** Every email identity on an instance; polls while one is still being verified. */
export function useSesIdentities(where: RegionParams) {
  return useQuery({
    queryKey: sesKeys.identities(where),
    queryFn: () => ses.listIdentities(where),
    refetchInterval: (q) =>
      q.state.data?.some((i) => i.verificationStatus === "PENDING") ? 3_000 : false,
  })
}

/** One email identity; polls while its verification is pending. */
export function useSesIdentity(where: RegionParams, identity: string) {
  return useQuery({
    queryKey: sesKeys.identity(where, identity),
    queryFn: () => ses.getIdentity(where, identity),
    refetchInterval: (q) => (q.state.data?.verificationStatus === "PENDING" ? 3_000 : false),
  })
}

/** Starts verifying an email address or a domain. */
export function useCreateSesIdentity(where: RegionParams) {
  return useChange(
    (identity: string) => ses.createIdentity(where, identity),
    sesKeys.identities(where),
  )
}

/** Deletes an email identity. Only the list is refetched: its own page would only fail. */
export function useDeleteSesIdentity(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (identity: string) => ses.deleteIdentity(where, identity),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.identities(where), exact: true }),
  })
}

/** Adds a domain's DKIM records to its Route 53 hosted zone; resolves to the zone's name. */
export function usePublishDkimRecords(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (identity: SesIdentityDetails) => ses.publishDkimRecords(where, identity),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: route53Keys.all(where) })
      qc.invalidateQueries({ queryKey: sesKeys.identities(where) })
    },
  })
}

/** Sends an email, Simple or from a template; resolves to its message ID. The send count changes, so the account refetches. */
export function useSendSesEmail(where: RegionParams) {
  return useChange((email: SesEmail) => ses.sendEmail(where, email), sesKeys.account(where))
}

/** The account's sending limits and switches; polls while a production access review is pending. */
export function useSesAccount(where: RegionParams) {
  return useQuery({
    queryKey: sesKeys.account(where),
    queryFn: () => ses.getAccount(where),
    refetchInterval: (q) => (q.state.data?.productionAccessReview === "PENDING" ? 1_000 : false),
  })
}

/** Asks to leave the sandbox. */
export function useRequestSesProductionAccess(where: RegionParams) {
  return useChange(() => ses.requestProductionAccess(where), sesKeys.account(where))
}

/** Every address on the account's suppression list. */
export function useSesSuppressedDestinations(where: RegionParams) {
  return useQuery({
    queryKey: sesKeys.suppressed(where),
    queryFn: () => ses.listSuppressedDestinations(where),
  })
}

/** Adds an address to the suppression list. */
export function usePutSesSuppressedDestination(where: RegionParams) {
  return useChange(
    ({ email, reason }: { email: string; reason: SesSuppressionReason }) =>
      ses.putSuppressedDestination(where, email, reason),
    sesKeys.suppressed(where),
  )
}

/** Removes an address from the suppression list. */
export function useDeleteSesSuppressedDestination(where: RegionParams) {
  return useChange(
    (email: string) => ses.deleteSuppressedDestination(where, email),
    sesKeys.suppressed(where),
  )
}

export function useSesTemplates(where: RegionParams) {
  return useQuery({
    queryKey: sesKeys.templates(where),
    queryFn: () => ses.listTemplates(where),
  })
}

export function useSesTemplate(where: RegionParams, name: string | undefined) {
  return useQuery({
    queryKey: sesKeys.template(where, name ?? ""),
    queryFn: () => ses.getTemplate(where, name ?? ""),
    enabled: name !== undefined,
  })
}

export function useSaveSesTemplate(where: RegionParams) {
  return useChange(
    ({ template, exists }: { template: SesTemplate; exists: boolean }) =>
      ses.saveTemplate(where, template, exists),
    sesKeys.all(where),
  )
}

export function useDeleteSesTemplate(where: RegionParams) {
  return useChange((name: string) => ses.deleteTemplate(where, name), sesKeys.all(where))
}

/** Renders a template with data; changes nothing. */
export function useRenderSesTemplate(where: RegionParams) {
  return useMutation({
    mutationFn: ({ name, data }: { name: string; data: string }) =>
      ses.renderTemplate(where, name, data),
  })
}

export function useSesConfigurationSets(where: RegionParams) {
  return useQuery({
    queryKey: sesKeys.configurationSets(where),
    queryFn: () => ses.listConfigurationSets(where),
  })
}

export function useCreateSesConfigurationSet(where: RegionParams) {
  return useChange((name: string) => ses.createConfigurationSet(where, name), sesKeys.all(where))
}

export function useDeleteSesConfigurationSet(where: RegionParams) {
  return useChange((name: string) => ses.deleteConfigurationSet(where, name), sesKeys.all(where))
}

export function useSetSesConfigurationSetSending(where: RegionParams) {
  return useChange(
    ({ name, enabled }: { name: string; enabled: boolean }) =>
      ses.setConfigurationSetSending(where, name, enabled),
    sesKeys.all(where),
  )
}

export function useAddSesSnsDestination(where: RegionParams, set: string) {
  return useChange(
    (destination: { name: string; topicArn: string; eventTypes: string[] }) =>
      ses.addSnsDestination(where, set, destination),
    sesKeys.all(where),
  )
}
