// Route 53: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { Jsonified, Route53 } from "../sdk"
import { isApexDefault, toDnsAnswer, toHostedZone, toResourceRecord } from "./map"

export { absoluteRecordName, decodeDnsName, isApexDefault, quoteTxtValue, recordTypes } from "./map"

import type { recordTypes } from "./map"

export type RecordType = (typeof recordTypes)[number]

/** A hosted zone as the list shows it. Its name ends with a dot, as Route 53 writes it. */
export type HostedZone = {
  id: string
  name: string
  comment: string
  private: boolean
  recordCount: number
}

/** One hosted zone, with the name servers of its delegation set. */
export type HostedZoneDetails = HostedZone & {
  nameServers: string[]
}

/** An alias record's target: another AWS resource, or a record in the same zone. */
export type AliasTarget = {
  dnsName: string
  hostedZoneId: string
  evaluateTargetHealth: boolean
}

/**
 * One record (a resource record set). raw is the record as Route 53 returned
 * it, without its empty members, since a DELETE has to repeat it exactly.
 */
export type ResourceRecord = {
  name: string
  type: string
  ttl?: number
  values: string[]
  alias?: AliasTarget
  /** Set on records with a routing policy (weighted, failover, …). */
  setIdentifier?: string
  raw: Record<string, unknown>
}

/** What the record form writes. */
export type RecordInput = {
  name: string
  type: RecordType
  ttl: number
  values: string[]
}

/** What Route 53's DNS answered for a name and type. */
export type DnsAnswer = {
  nameserver: string
  protocol: string
  recordData: string[]
  responseCode: string
}

// The parts of Route 53's outputs the UI reads, as they cross in a call.
type HostedZoneJson = Jsonified<Route53.HostedZone>
type ResourceRecordSetJson = Jsonified<Route53.ResourceRecordSet>

/** A record as Route 53 returned it (its raw), for repeating it in a DELETE. */
function rawRecordSet(record: ResourceRecord): ResourceRecordSetJson {
  return record.raw as ResourceRecordSetJson
}

/** Applies one batch of changes to a zone's records; all of them apply, or none. */
function changeRecords(instance: string, zone: string, changes: Jsonified<Route53.Change>[]) {
  return sdkCall<Route53.ChangeResourceRecordSetsRequest, Route53.ChangeResourceRecordSetsResponse>(
    instance,
    "route53",
    "ChangeResourceRecordSets",
    {
      HostedZoneId: zone,
      ChangeBatch: { Changes: changes },
    },
  )
}

/** Every record in a zone, in Route 53's order. */
async function listAllRecords(instance: string, zone: string): Promise<ResourceRecord[]> {
  const records: ResourceRecord[] = []
  let next: { name: string; type: Route53.RRType; identifier?: string } | undefined
  do {
    const output = await sdkCall<
      Route53.ListResourceRecordSetsRequest,
      Route53.ListResourceRecordSetsResponse
    >(instance, "route53", "ListResourceRecordSets", {
      HostedZoneId: zone,
      ...(next ? { StartRecordName: next.name, StartRecordType: next.type } : {}),
      ...(next?.identifier ? { StartRecordIdentifier: next.identifier } : {}),
    })
    for (const r of output.ResourceRecordSets ?? []) {
      records.push(toResourceRecord(r))
    }
    next = undefined
    if (output.IsTruncated && output.NextRecordName && output.NextRecordType) {
      next = {
        name: output.NextRecordName,
        type: output.NextRecordType,
        identifier: output.NextRecordIdentifier,
      }
    }
  } while (next)
  return records
}

/** A zone from an output, or a clear error when the output has none. */
function requireHostedZone(zone: HostedZoneJson | undefined, operation: string): HostedZoneJson {
  if (!zone) {
    throw new Error(`Route 53 returned no hosted zone from ${operation}`)
  }
  return zone
}

export const route53 = {
  /** Every hosted zone, sorted by name. */
  listHostedZones: async (instance: string): Promise<HostedZone[]> => {
    const zones: HostedZone[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<Route53.ListHostedZonesRequest, Route53.ListHostedZonesResponse>(
        instance,
        "route53",
        "ListHostedZones",
        { ...(marker ? { Marker: marker } : {}) },
      )
      for (const z of output.HostedZones ?? []) {
        zones.push(toHostedZone(z))
      }
      marker = output.IsTruncated ? (output.NextMarker ?? undefined) : undefined
    } while (marker)
    return zones.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One hosted zone, by its bare ID, with its name servers. */
  getHostedZone: async (instance: string, zone: string): Promise<HostedZoneDetails> => {
    const output = await sdkCall<Route53.GetHostedZoneRequest, Route53.GetHostedZoneResponse>(
      instance,
      "route53",
      "GetHostedZone",
      { Id: zone },
    )
    return {
      ...toHostedZone(requireHostedZone(output.HostedZone, "GetHostedZone")),
      nameServers: output.DelegationSet?.NameServers ?? [],
    }
  },

  /** Creates a public hosted zone and returns its bare ID. */
  createHostedZone: async (
    instance: string,
    zone: { name: string; comment?: string },
  ): Promise<string> => {
    const output = await sdkCall<Route53.CreateHostedZoneRequest, Route53.CreateHostedZoneResponse>(
      instance,
      "route53",
      "CreateHostedZone",
      {
        Name: zone.name,
        // Route 53 uses it to refuse a repeated request; each create here is a new one.
        CallerReference: crypto.randomUUID(),
        HostedZoneConfig: {
          PrivateZone: false,
          ...(zone.comment ? { Comment: zone.comment } : {}),
        },
      },
    )
    return toHostedZone(requireHostedZone(output.HostedZone, "CreateHostedZone")).id
  },

  /**
   * Deletes a hosted zone. Route 53 refuses while it holds records other than
   * its apex SOA and NS; with deleteRecords, those are deleted first, in one batch.
   */
  deleteHostedZone: async (instance: string, zone: string, deleteRecords: boolean) => {
    if (deleteRecords) {
      const details = await route53.getHostedZone(instance, zone)
      const records = await listAllRecords(instance, zone)
      const removable = records.filter((r) => !isApexDefault(r, details.name))
      if (removable.length > 0) {
        const changes = removable.map((r) => ({
          Action: "DELETE" as const,
          ResourceRecordSet: rawRecordSet(r),
        }))
        await changeRecords(instance, zone, changes)
      }
    }
    await sdkCall<Route53.DeleteHostedZoneRequest, Route53.DeleteHostedZoneResponse>(
      instance,
      "route53",
      "DeleteHostedZone",
      { Id: zone },
    )
  },

  /** Every record in a zone. */
  listRecords: (instance: string, zone: string) => listAllRecords(instance, zone),

  /** Creates a record, or replaces the one with the same name and type. */
  upsertRecord: (instance: string, zone: string, record: RecordInput) =>
    changeRecords(instance, zone, [
      {
        Action: "UPSERT",
        ResourceRecordSet: {
          Name: record.name,
          Type: record.type,
          TTL: record.ttl,
          ResourceRecords: record.values.map((value) => ({ Value: value })),
        },
      },
    ]),

  /** Creates or replaces several records in one batch: all or nothing. */
  upsertRecords: (instance: string, zone: string, records: RecordInput[]) =>
    changeRecords(
      instance,
      zone,
      records.map((record) => ({
        Action: "UPSERT" as const,
        ResourceRecordSet: {
          Name: record.name,
          Type: record.type,
          TTL: record.ttl,
          ResourceRecords: record.values.map((value) => ({ Value: value })),
        },
      })),
    ),

  /** Deletes several records in one batch: all or nothing. */
  deleteRecords: (instance: string, zone: string, records: ResourceRecord[]) =>
    changeRecords(
      instance,
      zone,
      records.map((r) => ({ Action: "DELETE" as const, ResourceRecordSet: rawRecordSet(r) })),
    ),

  /** Deletes a record; Route 53 needs it exactly as it is, values and TTL included. */
  deleteRecord: (instance: string, zone: string, record: ResourceRecord) =>
    changeRecords(instance, zone, [{ Action: "DELETE", ResourceRecordSet: rawRecordSet(record) }]),

  /** Asks Route 53's DNS for a name and type in a zone, as a resolver would. */
  testDnsAnswer: async (
    instance: string,
    zone: string,
    query: { name: string; type: RecordType },
  ): Promise<DnsAnswer> => {
    const output = await sdkCall<Route53.TestDNSAnswerRequest, Route53.TestDNSAnswerResponse>(
      instance,
      "route53",
      "TestDNSAnswer",
      {
        HostedZoneId: zone,
        RecordName: query.name,
        RecordType: query.type,
      },
    )
    return toDnsAnswer(output)
  },
}
