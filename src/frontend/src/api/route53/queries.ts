// Route 53: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { type RecordInput, type RecordType, type ResourceRecord, route53 } from "./client"

/** Route 53's query keys; other consoles refresh Route 53's queries through all. */
export const route53Keys = {
  all: (where: RegionParams) => ["route53", where] as const,
  zones: (where: RegionParams) => ["route53", where, "zones"] as const,
  zone: (where: RegionParams, zone: string) => ["route53", where, "zone", zone] as const,
  records: (where: RegionParams, zone: string) =>
    ["route53", where, "zone", zone, "records"] as const,
}

/** Every hosted zone on an instance. */
export function useHostedZones(where: RegionParams) {
  return useQuery({
    queryKey: route53Keys.zones(where),
    queryFn: () => route53.listHostedZones(where),
  })
}

/** One hosted zone, by its bare ID. */
export function useHostedZone(where: RegionParams, zone: string) {
  return useQuery({
    queryKey: route53Keys.zone(where, zone),
    queryFn: () => route53.getHostedZone(where, zone),
  })
}

/** Every record in a hosted zone. */
export function useResourceRecords(where: RegionParams, zone: string) {
  return useQuery({
    queryKey: route53Keys.records(where, zone),
    queryFn: () => route53.listRecords(where, zone),
  })
}

/** Creates a public hosted zone; resolves to its bare ID. */
export function useCreateHostedZone(where: RegionParams) {
  return useChange(
    (zone: { name: string; comment?: string }) => route53.createHostedZone(where, zone),
    route53Keys.zones(where),
  )
}

/**
 * Deletes a hosted zone, and with deleteRecords its records first. Only the
 * list is refetched: the deleted zone's own views would only fail.
 */
export function useDeleteHostedZone(where: RegionParams) {
  return useChange(
    ({ zone, deleteRecords }: { zone: string; deleteRecords: boolean }) =>
      route53.deleteHostedZone(where, zone, deleteRecords),
    route53Keys.zones(where),
  )
}

/** Creates or replaces a record; the zone's record count changes too, so all of Route 53 refetches. */
export function useUpsertRecord(where: RegionParams, zone: string) {
  return useChange(
    (record: RecordInput) => route53.upsertRecord(where, zone, record),
    route53Keys.all(where),
  )
}

/** Deletes one record exactly as listed. */
export function useDeleteRecord(where: RegionParams, zone: string) {
  return useChange(
    (record: ResourceRecord) => route53.deleteRecord(where, zone, record),
    route53Keys.all(where),
  )
}

/** Deletes several records in one all-or-nothing batch. */
export function useDeleteRecords(where: RegionParams, zone: string) {
  return useChange(
    (records: ResourceRecord[]) => route53.deleteRecords(where, zone, records),
    route53Keys.all(where),
  )
}

/** Creates or replaces several records (pasted BIND lines) in one all-or-nothing batch. */
export function useUpsertRecords(where: RegionParams, zone: string) {
  return useChange(
    (records: RecordInput[]) => route53.upsertRecords(where, zone, records),
    route53Keys.all(where),
  )
}

/** Asks Route 53's DNS for a name and type in a zone; changes nothing. */
export function useTestDnsAnswer(where: RegionParams, zone: string) {
  return useMutation({
    mutationFn: (query: { name: string; type: RecordType }) =>
      route53.testDnsAnswer(where, zone, query),
  })
}
