// ACM certificates as the console finds, cleans up and links them: the
// filter, leftover requests, what "in use by" points at, and the hosted zones
// validation still needs. Plain functions, no React, so `just test-web` tests
// them under plain Node.

import type { AcmCertificate, AcmValidationRecord } from "../../api/acm/client.ts"
import { acmZoneForRecord } from "../../api/acm/map.ts"
import type { HostedZone } from "../../api/route53/client.ts"

/** Whether a certificate matches the filter text (a name) and the status chosen ("" for any). */
export function certificateMatches(
  certificate: AcmCertificate,
  filter: string,
  status: string,
): boolean {
  if (status !== "" && certificate.status !== status) return false
  const wanted = filter.trim().toLowerCase()
  return wanted === "" || certificate.domain.toLowerCase().includes(wanted)
}

/** Requests that will never be issued: failed, or timed out waiting for validation. */
export function isLeftover(certificate: AcmCertificate): boolean {
  return certificate.status === "FAILED" || certificate.status === "VALIDATION_TIMED_OUT"
}

/** A page in the app for an ARN in "in use by", when the app has one. */
export type InUseLink = { kind: "cloudfront"; distribution: string } | { kind: "none" }

/** Where an "in use by" ARN leads: a CloudFront distribution's page, or nowhere. */
export function inUseLink(arn: string): InUseLink {
  const cloudfront = /^arn:aws:cloudfront::\d+:distribution\/(.+)$/.exec(arn)
  if (cloudfront) return { kind: "cloudfront", distribution: cloudfront[1] }
  return { kind: "none" }
}

/**
 * The hosted zones to create so every record has one: for each record with no
 * public zone, a zone named after the domain it validates (without "*."),
 * each once.
 */
export function zonesToCreate(
  records: { domain: string; record: AcmValidationRecord }[],
  zones: HostedZone[],
): string[] {
  const names: string[] = []
  for (const { domain, record } of records) {
    if (acmZoneForRecord(zones, record.name)) continue
    const name = domain.replace(/^\*\./, "").toLowerCase()
    if (!names.includes(name)) names.push(name)
  }
  return names
}
