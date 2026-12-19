// ACM: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { HostedZone } from "../route53/client"
import type { ACM, Jsonified } from "../sdk"
import type {
  AcmCertificate,
  AcmCertificateDetails,
  AcmDomainValidation,
  AcmTag,
  AcmValidationRecord,
} from "./client"

/**
 * The members of a certificate that the list shows, as they cross in a call:
 * ListCertificates' summaries and DescribeCertificate's details both have them.
 */
type AcmSummaryJson = Jsonified<
  Pick<
    ACM.CertificateSummary,
    "CertificateArn" | "DomainName" | "Status" | "Type" | "InUse" | "NotAfter" | "KeyAlgorithm"
  >
>

/** A certificate's ID: the last part of its ARN. */
export function acmCertificateId(arn: string): string {
  return arn.slice(arn.lastIndexOf("/") + 1)
}

/** One list entry in the UI's shape. */
export function acmCertificate(summary: AcmSummaryJson): AcmCertificate {
  const arn = summary.CertificateArn ?? ""
  return {
    arn: arn,
    id: acmCertificateId(arn),
    domain: summary.DomainName ?? "",
    status: summary.Status ?? "",
    type: summary.Type ?? "",
    inUse: summary.InUse ?? false,
    notAfter: summary.NotAfter ?? undefined,
    keyAlgorithm: summary.KeyAlgorithm ?? undefined,
  }
}

/** How one of a certificate's domain names is being validated. */
export function acmDomainValidation(v: Jsonified<ACM.DomainValidation>): AcmDomainValidation {
  return {
    domain: v.DomainName ?? "",
    method: v.ValidationMethod ?? "",
    status: v.ValidationStatus ?? "",
    record: v.ResourceRecord
      ? {
          name: v.ResourceRecord.Name ?? "",
          type: v.ResourceRecord.Type ?? "",
          value: v.ResourceRecord.Value ?? "",
        }
      : undefined,
  }
}

/** One certificate, as DescribeCertificate reports it. */
export function acmCertificateDetails(c: Jsonified<ACM.CertificateDetail>): AcmCertificateDetails {
  return {
    ...acmCertificate(c),
    // DescribeCertificate names the resources instead of saying whether there are any.
    inUse: (c.InUseBy ?? []).length > 0,
    alternativeNames: c.SubjectAlternativeNames ?? [],
    keyAlgorithm: c.KeyAlgorithm ?? "",
    issuer: c.Issuer ?? "",
    serial: c.Serial ?? undefined,
    notBefore: c.NotBefore ?? undefined,
    created: c.CreatedAt ?? undefined,
    issued: c.IssuedAt ?? undefined,
    imported: c.ImportedAt ?? undefined,
    failureReason: c.FailureReason || undefined,
    renewalEligibility: c.RenewalEligibility ?? "",
    inUseBy: c.InUseBy ?? [],
    subject: c.Subject ?? undefined,
    signatureAlgorithm: c.SignatureAlgorithm ?? undefined,
    keyUsages: (c.KeyUsages ?? []).map((u) => u.Name ?? "").filter((n) => n !== ""),
    extendedKeyUsages: (c.ExtendedKeyUsages ?? []).map((u) => u.Name ?? "").filter((n) => n !== ""),
    exportable: c.Options?.Export === "ENABLED",
    validations: (c.DomainValidationOptions ?? []).map(acmDomainValidation),
  }
}

/** A certificate's tags, sorted by key. */
export function acmTags(tags: Jsonified<ACM.Tag>[]): AcmTag[] {
  const mapped = tags.map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
  return mapped.sort((a, b) => a.key.localeCompare(b.key))
}

/**
 * The DNS records a certificate's validations ask for, each once: a wildcard
 * and its parent name share one record.
 */
export function acmValidationRecords(validations: AcmDomainValidation[]): AcmValidationRecord[] {
  const records = validations
    .map((v) => v.record)
    .filter((r): r is AcmValidationRecord => r !== undefined)
  return records.filter((r, i) => records.findIndex((o) => o.name === r.name) === i)
}

/** A DNS name without its trailing dot, in lower case. */
function acmBareName(name: string): string {
  return name.toLowerCase().replace(/\.$/, "")
}

/**
 * The public hosted zone that answers for a record name: the one with the
 * longest matching name. A private zone is left out: ACM looks records up in
 * public DNS, so a record there proves nothing.
 */
export function acmZoneForRecord(zones: HostedZone[], recordName: string): HostedZone | undefined {
  const name = acmBareName(recordName)
  const matching = zones.filter((z) => {
    const zoneName = acmBareName(z.name)
    return !z.private && (name === zoneName || name.endsWith(`.${zoneName}`))
  })
  return matching.sort((a, b) => b.name.length - a.name.length)[0]
}
