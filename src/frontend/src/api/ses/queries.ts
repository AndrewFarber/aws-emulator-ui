// SES: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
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
  all: (instance: string) => ["ses", instance] as const,
  identities: (instance: string) => ["ses", instance, "identities"] as const,
  identity: (instance: string, identity: string) =>
    ["ses", instance, "identities", identity] as const,
  account: (instance: string) => ["ses", instance, "account"] as const,
  suppressed: (instance: string) => ["ses", instance, "suppressed"] as const,
  templates: (instance: string) => ["ses", instance, "templates"] as const,
  template: (instance: string, name: string) => ["ses", instance, "template", name] as const,
  configurationSets: (instance: string) => ["ses", instance, "configuration-sets"] as const,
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
  return useChange(
    (identity: string) => ses.createIdentity(instance, identity),
    sesKeys.identities(instance),
  )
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
      qc.invalidateQueries({ queryKey: route53Keys.all(instance) })
      qc.invalidateQueries({ queryKey: sesKeys.identities(instance) })
    },
  })
}

/** Sends an email, Simple or from a template; resolves to its message ID. The send count changes, so the account refetches. */
export function useSendSesEmail(instance: string) {
  return useChange((email: SesEmail) => ses.sendEmail(instance, email), sesKeys.account(instance))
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
  return useChange(() => ses.requestProductionAccess(instance), sesKeys.account(instance))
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
  return useChange(
    ({ email, reason }: { email: string; reason: SesSuppressionReason }) =>
      ses.putSuppressedDestination(instance, email, reason),
    sesKeys.suppressed(instance),
  )
}

/** Removes an address from the suppression list. */
export function useDeleteSesSuppressedDestination(instance: string) {
  return useChange(
    (email: string) => ses.deleteSuppressedDestination(instance, email),
    sesKeys.suppressed(instance),
  )
}

export function useSesTemplates(instance: string) {
  return useQuery({
    queryKey: sesKeys.templates(instance),
    queryFn: () => ses.listTemplates(instance),
  })
}

export function useSesTemplate(instance: string, name: string | undefined) {
  return useQuery({
    queryKey: sesKeys.template(instance, name ?? ""),
    queryFn: () => ses.getTemplate(instance, name ?? ""),
    enabled: name !== undefined,
  })
}

export function useSaveSesTemplate(instance: string) {
  return useChange(
    ({ template, exists }: { template: SesTemplate; exists: boolean }) =>
      ses.saveTemplate(instance, template, exists),
    sesKeys.all(instance),
  )
}

export function useDeleteSesTemplate(instance: string) {
  return useChange((name: string) => ses.deleteTemplate(instance, name), sesKeys.all(instance))
}

/** Renders a template with data; changes nothing. */
export function useRenderSesTemplate(instance: string) {
  return useMutation({
    mutationFn: ({ name, data }: { name: string; data: string }) =>
      ses.renderTemplate(instance, name, data),
  })
}

export function useSesConfigurationSets(instance: string) {
  return useQuery({
    queryKey: sesKeys.configurationSets(instance),
    queryFn: () => ses.listConfigurationSets(instance),
  })
}

export function useCreateSesConfigurationSet(instance: string) {
  return useChange(
    (name: string) => ses.createConfigurationSet(instance, name),
    sesKeys.all(instance),
  )
}

export function useDeleteSesConfigurationSet(instance: string) {
  return useChange(
    (name: string) => ses.deleteConfigurationSet(instance, name),
    sesKeys.all(instance),
  )
}

export function useSetSesConfigurationSetSending(instance: string) {
  return useChange(
    ({ name, enabled }: { name: string; enabled: boolean }) =>
      ses.setConfigurationSetSending(instance, name, enabled),
    sesKeys.all(instance),
  )
}

export function useAddSesSnsDestination(instance: string, set: string) {
  return useChange(
    (destination: { name: string; topicArn: string; eventTypes: string[] }) =>
      ses.addSnsDestination(instance, set, destination),
    sesKeys.all(instance),
  )
}
