// Route 53: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type RecordInput, type RecordType, type ResourceRecord, route53 } from "./client"

const route53Keys = {
  all: (instance: string) => ["route53", instance] as const,
  zones: (instance: string) => ["route53", instance, "zones"] as const,
  zone: (instance: string, zone: string) => ["route53", instance, "zone", zone] as const,
  records: (instance: string, zone: string) =>
    ["route53", instance, "zone", zone, "records"] as const,
}

/** Every hosted zone on an instance. */
export function useHostedZones(instance: string) {
  return useQuery({
    queryKey: route53Keys.zones(instance),
    queryFn: () => route53.listHostedZones(instance),
  })
}

/** One hosted zone, by its bare ID. */
export function useHostedZone(instance: string, zone: string) {
  return useQuery({
    queryKey: route53Keys.zone(instance, zone),
    queryFn: () => route53.getHostedZone(instance, zone),
  })
}

/** Every record in a hosted zone. */
export function useResourceRecords(instance: string, zone: string) {
  return useQuery({
    queryKey: route53Keys.records(instance, zone),
    queryFn: () => route53.listRecords(instance, zone),
  })
}

/** Creates a public hosted zone; resolves to its bare ID. */
export function useCreateHostedZone(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (zone: { name: string; comment?: string }) =>
      route53.createHostedZone(instance, zone),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.zones(instance) }),
  })
}

/**
 * Deletes a hosted zone, and with deleteRecords its records first. Only the
 * list is refetched: the deleted zone's own views would only fail.
 */
export function useDeleteHostedZone(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ zone, deleteRecords }: { zone: string; deleteRecords: boolean }) =>
      route53.deleteHostedZone(instance, zone, deleteRecords),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.zones(instance) }),
  })
}

/** Creates or replaces a record; the zone's record count changes too, so all of Route 53 refetches. */
export function useUpsertRecord(instance: string, zone: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (record: RecordInput) => route53.upsertRecord(instance, zone, record),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.all(instance) }),
  })
}

/** Deletes one record exactly as listed. */
export function useDeleteRecord(instance: string, zone: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (record: ResourceRecord) => route53.deleteRecord(instance, zone, record),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.all(instance) }),
  })
}

/** Deletes several records in one all-or-nothing batch. */
export function useDeleteRecords(instance: string, zone: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (records: ResourceRecord[]) => route53.deleteRecords(instance, zone, records),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.all(instance) }),
  })
}

/** Creates or replaces several records (pasted BIND lines) in one all-or-nothing batch. */
export function useUpsertRecords(instance: string, zone: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (records: RecordInput[]) => route53.upsertRecords(instance, zone, records),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.all(instance) }),
  })
}

/** Asks Route 53's DNS for a name and type in a zone; changes nothing. */
export function useTestDnsAnswer(instance: string, zone: string) {
  return useMutation({
    mutationFn: (query: { name: string; type: RecordType }) =>
      route53.testDnsAnswer(instance, zone, query),
  })
}
