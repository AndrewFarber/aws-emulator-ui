// Route 53: its outputs, as they cross in a call, in the shapes its console
// works with, and the names its records use. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

import type { Jsonified, Route53 } from "../sdk"
import type { DnsAnswer, HostedZone, ResourceRecord } from "./client"

/** The record types the record form offers. */
export const recordTypes = ["A", "AAAA", "CNAME", "TXT", "MX", "NS", "SRV", "CAA", "PTR"] as const

/** The prefix Route 53 puts before a hosted zone's ID; the app's routes use the bare ID. */
const hostedZonePrefix = "/hostedzone/"

/** A hosted zone's ID without the /hostedzone/ prefix, as the app's routes use it. */
export function bareZoneId(id: string): string {
  return id.startsWith(hostedZonePrefix) ? id.slice(hostedZonePrefix.length) : id
}

/** A DNS name as people write it: Route 53 escapes some characters, such as * as \052. */
export function decodeDnsName(name: string): string {
  return name.replace(/\\(\d{3})/g, (_, octal: string) =>
    String.fromCharCode(Number.parseInt(octal, 8)),
  )
}

/** A name with its trailing dot, as Route 53 writes names. */
function withDot(name: string): string {
  return name.endsWith(".") ? name : `${name}.`
}

/**
 * The full name for what someone typed in a zone: "www" is www.<zone>, an empty
 * name or "@" is the zone's apex, and a name already ending in the zone stays as it is.
 */
export function absoluteRecordName(typed: string, zoneName: string): string {
  const zone = withDot(zoneName)
  const name = withDot(typed.trim())
  if (name === "." || name === "@.") return zone
  if (name === zone || name.endsWith(`.${zone}`)) return name
  return `${name}${zone}`
}

/** A TXT value in quotes, as Route 53 requires; a value already quoted is left alone. */
export function quoteTxtValue(value: string): string {
  if (value.startsWith('"')) return value
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
  return `"${escaped}"`
}

/** Whether a record is the zone's own SOA or NS at its apex, which Route 53 keeps. */
export function isApexDefault(record: ResourceRecord, zoneName: string): boolean {
  const apex = record.name === withDot(zoneName)
  return apex && (record.type === "SOA" || record.type === "NS")
}

/** The members of an object that hold a value: no nulls and no empty strings. */
function withoutEmpty(json: object): Record<string, unknown> {
  const kept: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(json)) {
    if (value === null || value === "") continue
    kept[key] = value
  }
  return kept
}

/** A hosted zone as the list shows it. */
export function toHostedZone(z: Jsonified<Route53.HostedZone>): HostedZone {
  return {
    id: bareZoneId(z.Id ?? ""),
    name: z.Name ?? "",
    comment: z.Config?.Comment ?? "",
    private: z.Config?.PrivateZone ?? false,
    recordCount: z.ResourceRecordSetCount ?? 0,
  }
}

/** One record, with its raw form for repeating it in a DELETE. */
export function toResourceRecord(r: Jsonified<Route53.ResourceRecordSet>): ResourceRecord {
  const alias = r.AliasTarget
  return {
    name: r.Name ?? "",
    type: r.Type ?? "",
    ttl: r.TTL ?? undefined,
    values: (r.ResourceRecords ?? []).map((v) => v.Value ?? ""),
    alias: alias
      ? {
          dnsName: alias.DNSName ?? "",
          hostedZoneId: alias.HostedZoneId ?? "",
          evaluateTargetHealth: alias.EvaluateTargetHealth ?? false,
        }
      : undefined,
    setIdentifier: r.SetIdentifier ?? undefined,
    raw: withoutEmpty(r),
  }
}

/** What Route 53's DNS answered, from TestDNSAnswer's output. */
export function toDnsAnswer(output: Jsonified<Route53.TestDNSAnswerResponse>): DnsAnswer {
  return {
    nameserver: output.Nameserver ?? "",
    protocol: output.Protocol ?? "",
    recordData: output.RecordData ?? [],
    responseCode: output.ResponseCode ?? "",
  }
}
