// ACM: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  type AcmCertificateDetails,
  type AcmImport,
  type AcmNewCertificate,
  type AcmTag,
  acm,
} from "./client"

const acmKeys = {
  certificates: (instance: string) => ["acm", instance, "certificates"] as const,
  certificate: (instance: string, id: string) => ["acm", instance, "certificates", id] as const,
  pem: (instance: string, id: string) => ["acm", instance, "certificates", id, "pem"] as const,
  tags: (instance: string, id: string) => ["acm", instance, "certificates", id, "tags"] as const,
}

/** Every certificate on an instance; polls while one is waiting for validation. */
export function useAcmCertificates(instance: string) {
  return useQuery({
    queryKey: acmKeys.certificates(instance),
    queryFn: () => acm.listCertificates(instance),
    refetchInterval: (q) =>
      q.state.data?.some((c) => c.status === "PENDING_VALIDATION") ? 3_000 : false,
  })
}

/** One certificate, by its ID; polls while it's waiting for validation. */
export function useAcmCertificate(instance: string, id: string) {
  return useQuery({
    queryKey: acmKeys.certificate(instance, id),
    queryFn: () => acm.describeCertificate(instance, id),
    refetchInterval: (q) => (q.state.data?.status === "PENDING_VALIDATION" ? 3_000 : false),
  })
}

/** A certificate's PEM text and chain; ACM refuses until it's issued, so there's no retry. */
export function useAcmCertificatePem(instance: string, id: string, arn: string) {
  return useQuery({
    queryKey: acmKeys.pem(instance, id),
    queryFn: () => acm.getCertificatePem(instance, arn),
    retry: false,
  })
}

/** Requests a public certificate validated by DNS; resolves to its ID. */
export function useRequestAcmCertificate(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (request: AcmNewCertificate) => acm.requestCertificate(instance, request),
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.certificates(instance) }),
  })
}

/**
 * Imports a certificate and its private key; resolves to its ID. gcTime 0
 * drops the mutation, private key and all, as soon as the form resets it.
 */
export function useImportAcmCertificate(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (pems: AcmImport) => acm.importCertificate(instance, pems),
    gcTime: 0,
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.certificates(instance) }),
  })
}

/**
 * Exports a certificate with its private key, encrypted with the passphrase.
 * gcTime 0, so the key never stays in the cache; the dialog resets it at once.
 */
export function useExportAcmCertificate(instance: string) {
  return useMutation({
    mutationFn: ({ arn, passphrase }: { arn: string; passphrase: string }) =>
      acm.exportCertificate(instance, arn, passphrase),
    gcTime: 0,
  })
}

/** Deletes a certificate. Only the list is refetched: its own page would only fail. */
export function useDeleteAcmCertificate(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => acm.deleteCertificate(instance, arn),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: acmKeys.certificates(instance), exact: true }),
  })
}

/** Renews a private certificate. */
export function useRenewAcmCertificate(instance: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => acm.renewCertificate(instance, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.certificate(instance, id) }),
  })
}

/** Adds a certificate's DNS validation records to Route 53; resolves to the zones' names. */
export function usePublishAcmValidationRecords(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      certificate,
      createZones,
    }: {
      certificate: AcmCertificateDetails
      createZones: boolean
    }) => acm.publishValidationRecords(instance, certificate, createZones),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["route53", instance] })
      qc.invalidateQueries({ queryKey: acmKeys.certificates(instance) })
    },
  })
}

/** A certificate's tags. */
export function useAcmTags(instance: string, id: string, arn: string) {
  return useQuery({
    queryKey: acmKeys.tags(instance, id),
    queryFn: () => acm.listTags(instance, arn),
  })
}

/** Adds a tag to a certificate, or changes its value. */
export function useAddAcmTag(instance: string, id: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (tag: AcmTag) => acm.addTag(instance, arn, tag),
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.tags(instance, id) }),
  })
}

/** Removes a tag from a certificate by its key. */
export function useRemoveAcmTag(instance: string, id: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (key: string) => acm.removeTag(instance, arn, key),
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.tags(instance, id) }),
  })
}
