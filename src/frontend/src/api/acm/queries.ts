// ACM: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { route53Keys } from "../route53/queries"
import {
  type AcmCertificateDetails,
  type AcmImport,
  type AcmNewCertificate,
  type AcmTag,
  acm,
} from "./client"

const acmKeys = {
  certificates: (where: RegionParams) => ["acm", where, "certificates"] as const,
  certificate: (where: RegionParams, id: string) => ["acm", where, "certificates", id] as const,
  pem: (where: RegionParams, id: string) => ["acm", where, "certificates", id, "pem"] as const,
  tags: (where: RegionParams, id: string) => ["acm", where, "certificates", id, "tags"] as const,
}

/** Every certificate on an instance; polls while one is waiting for validation. */
export function useAcmCertificates(where: RegionParams) {
  return useQuery({
    queryKey: acmKeys.certificates(where),
    queryFn: () => acm.listCertificates(where),
    refetchInterval: (q) =>
      q.state.data?.some((c) => c.status === "PENDING_VALIDATION") ? 3_000 : false,
  })
}

/** One certificate, by its ID; polls while it's waiting for validation. */
export function useAcmCertificate(where: RegionParams, id: string) {
  return useQuery({
    queryKey: acmKeys.certificate(where, id),
    queryFn: () => acm.describeCertificate(where, id),
    refetchInterval: (q) => (q.state.data?.status === "PENDING_VALIDATION" ? 3_000 : false),
  })
}

/** A certificate's PEM text and chain; ACM refuses until it's issued, so there's no retry. */
export function useAcmCertificatePem(where: RegionParams, id: string, arn: string) {
  return useQuery({
    queryKey: acmKeys.pem(where, id),
    queryFn: () => acm.getCertificatePem(where, arn),
    retry: false,
  })
}

/** Requests a public certificate validated by DNS; resolves to its ID. */
export function useRequestAcmCertificate(where: RegionParams) {
  return useChange(
    (request: AcmNewCertificate) => acm.requestCertificate(where, request),
    acmKeys.certificates(where),
  )
}

/**
 * Imports a certificate and its private key; resolves to its ID. gcTime 0
 * drops the mutation, private key and all, as soon as the form resets it.
 */
export function useImportAcmCertificate(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (pems: AcmImport) => acm.importCertificate(where, pems),
    gcTime: 0,
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.certificates(where) }),
  })
}

/**
 * Exports a certificate with its private key, encrypted with the passphrase.
 * gcTime 0, so the key never stays in the cache; the dialog resets it at once.
 */
export function useExportAcmCertificate(where: RegionParams) {
  return useMutation({
    mutationFn: ({ arn, passphrase }: { arn: string; passphrase: string }) =>
      acm.exportCertificate(where, arn, passphrase),
    gcTime: 0,
  })
}

/** Deletes a certificate. Only the list is refetched: its own page would only fail. */
export function useDeleteAcmCertificate(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => acm.deleteCertificate(where, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.certificates(where), exact: true }),
  })
}

/** Renews a private certificate. */
export function useRenewAcmCertificate(where: RegionParams, id: string) {
  return useChange(
    (arn: string) => acm.renewCertificate(where, arn),
    acmKeys.certificate(where, id),
  )
}

/** Adds a certificate's DNS validation records to Route 53; resolves to the zones' names. */
export function usePublishAcmValidationRecords(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      certificate,
      createZones,
    }: {
      certificate: AcmCertificateDetails
      createZones: boolean
    }) => acm.publishValidationRecords(where, certificate, createZones),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: route53Keys.all(where) })
      qc.invalidateQueries({ queryKey: acmKeys.certificates(where) })
    },
  })
}

/** A certificate's tags. */
export function useAcmTags(where: RegionParams, id: string, arn: string) {
  return useQuery({
    queryKey: acmKeys.tags(where, id),
    queryFn: () => acm.listTags(where, arn),
  })
}

/** Adds a tag to a certificate, or changes its value. */
export function useAddAcmTag(where: RegionParams, id: string, arn: string) {
  return useChange((tag: AcmTag) => acm.addTag(where, arn, tag), acmKeys.tags(where, id))
}

/** Removes a tag from a certificate by its key. */
export function useRemoveAcmTag(where: RegionParams, id: string, arn: string) {
  return useChange((key: string) => acm.removeTag(where, arn, key), acmKeys.tags(where, id))
}
