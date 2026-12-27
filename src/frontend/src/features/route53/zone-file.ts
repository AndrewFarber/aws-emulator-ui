// A hosted zone's records as people read, paste and copy them: BIND lines,
// what an alias points at, how a record routes, and the records filter.
// Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { RecordInput, RecordType, ResourceRecord } from "../../api/route53/client.ts"
import { decodeDnsName, recordTypes } from "../../api/route53/map.ts"

/** CloudFront's hosted zone ID, the same in every account, which its aliases name. */
const cloudFrontZone = "Z2FDTNDATAQYW2"

/** The service an alias points at, from its target's zone ID and name. */
export function aliasService(
  target: { dnsName: string; hostedZoneId: string },
  zone: string,
): string {
  const name = target.dnsName.toLowerCase()
  if (target.hostedZoneId === cloudFrontZone || name.endsWith(".cloudfront.net.")) {
    return "CloudFront"
  }
  if (target.hostedZoneId.replace(/^\/hostedzone\//, "") === zone) return "This zone"
  if (name.includes(".execute-api.")) return "API Gateway"
  if (name.includes(".elb.amazonaws.com")) return "Load balancer"
  if (name.startsWith("s3-website") || name.includes(".s3-website")) return "S3 website"
  return "Another zone"
}

/** How a record with a routing policy routes, in words; undefined for a simple record. */
export function routingOf(record: ResourceRecord): string | undefined {
  const raw = record.raw
  if (typeof raw.Weight === "number") return `weight ${raw.Weight}`
  if (typeof raw.Failover === "string") return `failover ${raw.Failover.toLowerCase()}`
  if (typeof raw.Region === "string") return `latency, ${raw.Region}`
  if (raw.MultiValueAnswer === true) return "multivalue"
  if (raw.GeoLocation) return "geolocation"
  return undefined
}

/** Whether a record matches the filter text (name or value) and type ("" for any). */
export function recordMatches(record: ResourceRecord, filter: string, type: string): boolean {
  if (type !== "" && record.type !== type) return false
  const wanted = filter.trim().toLowerCase()
  if (wanted === "") return true
  const fields = [decodeDnsName(record.name), ...record.values, record.alias?.dnsName ?? ""]
  return fields.some((field) => field.toLowerCase().includes(wanted))
}

/** The zone's records as BIND lines; aliases, which BIND can't hold, become comments. */
export function zoneFile(records: ResourceRecord[], zoneName: string): string {
  const lines = [`$ORIGIN ${zoneName}`]
  for (const record of records) {
    const name = decodeDnsName(record.name)
    if (record.alias) {
      lines.push(`; ${name} ${record.type} alias to ${record.alias.dnsName}`)
      continue
    }
    for (const value of record.values) {
      lines.push(`${name} ${record.ttl ?? 300} IN ${record.type} ${value}`)
    }
  }
  return `${lines.join("\n")}\n`
}

/** Records pasted as BIND lines, grouped by name and type, or why they can't be read. */
export type ParsedZone = { records: RecordInput[]; problem?: string }

/** A name as BIND writes it, made absolute in the zone: "@" is the apex, a name without a dot is in it. */
function absoluteName(name: string, zoneName: string): string {
  const zone = zoneName.endsWith(".") ? zoneName : `${zoneName}.`
  if (name === "@") return zone
  if (name.endsWith(".")) return name
  return `${name}.${zone}`
}

/** The TTL a pasted line without one gets, in seconds. */
const defaultTtl = 300

/**
 * BIND lines: "name [ttl] [IN] TYPE value", comments after ";", "$ORIGIN"
 * and "$TTL" lines skipped. Lines with the same name and type become one
 * record with several values, the first line's TTL.
 */
export function parseZoneFile(text: string, zoneName: string): ParsedZone {
  const byKey = new Map<string, RecordInput>()
  for (const [index, raw] of text.split("\n").entries()) {
    const line = raw.replace(/;.*$/, "").trim()
    if (line === "" || line.startsWith("$")) continue
    const parts = line.split(/\s+/)
    const name = parts.shift() ?? ""
    let ttl = defaultTtl
    if (/^\d+$/.test(parts[0] ?? "")) ttl = Number(parts.shift())
    if ((parts[0] ?? "").toUpperCase() === "IN") parts.shift()
    const type = (parts.shift() ?? "").toUpperCase()
    const value = parts.join(" ")
    if (!(recordTypes as readonly string[]).includes(type)) {
      return { records: [], problem: `Line ${index + 1}: "${type}" isn't a type this form adds.` }
    }
    if (value === "") return { records: [], problem: `Line ${index + 1} has no value.` }
    const absolute = absoluteName(name, zoneName)
    const key = `${absolute} ${type}`
    const existing = byKey.get(key)
    if (existing) existing.values.push(value)
    else byKey.set(key, { name: absolute, type: type as RecordType, ttl, values: [value] })
  }
  return { records: [...byKey.values()] }
}
