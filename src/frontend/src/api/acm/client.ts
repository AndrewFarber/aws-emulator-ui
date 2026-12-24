// ACM: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { zonesToCreate } from "@/api/acm/acm-data"
import type { RegionParams } from "@/api/types"
import { whereText } from "@/lib/region-choice"
import { arnName } from "../../lib/arn.ts"
import { sdkCall } from "../client"
import { type HostedZone, route53 } from "../route53/client"
import type { ACM } from "../sdk"
import {
  acmCertificate,
  acmCertificateDetails,
  acmTags,
  acmValidationRecords,
  acmZoneForRecord,
} from "./map"

/** The key algorithms the request form offers; RSA_2048 is ACM's default. */
export const acmKeyAlgorithms = ["RSA_2048", "EC_prime256v1", "EC_secp384r1"] as const

export type AcmKeyAlgorithm = (typeof acmKeyAlgorithms)[number]

/** A certificate as the list shows it. id is the last part of its ARN. */
export type AcmCertificate = {
  arn: string
  id: string
  domain: string
  /** PENDING_VALIDATION, ISSUED, INACTIVE, EXPIRED, VALIDATION_TIMED_OUT, REVOKED or FAILED. */
  status: string
  /** AMAZON_ISSUED, IMPORTED or PRIVATE. */
  type: string
  inUse: boolean
  notAfter?: string
  keyAlgorithm?: string
}

/** The DNS record that proves control of one domain name. */
export type AcmValidationRecord = { name: string; type: string; value: string }

/** How one of a certificate's domain names is being validated. */
export type AcmDomainValidation = {
  domain: string
  /** DNS, EMAIL or HTTP; empty for an imported certificate. */
  method: string
  /** PENDING_VALIDATION, SUCCESS or FAILED. */
  status: string
  record?: AcmValidationRecord
}

/** One certificate, as DescribeCertificate reports it. */
export type AcmCertificateDetails = AcmCertificate & {
  alternativeNames: string[]
  keyAlgorithm: string
  issuer: string
  serial?: string
  notBefore?: string
  created?: string
  imported?: string
  /** Why a request failed, when its status is FAILED. */
  failureReason?: string
  renewalEligibility: string
  /** The ARNs of the AWS resources that use the certificate. */
  inUseBy: string[]
  subject?: string
  signatureAlgorithm?: string
  keyUsages: string[]
  extendedKeyUsages: string[]
  /** Whether its private key can be exported (requested with Export ENABLED). */
  exportable: boolean
  validations: AcmDomainValidation[]
}

/** What the request form sends: the names to cover and the key to make. */
export type AcmNewCertificate = {
  domain: string
  alternativeNames: string[]
  keyAlgorithm: AcmKeyAlgorithm
  /** Lets ExportCertificate return the private key later. */
  exportable: boolean
}

/** What the import form sends, each part as PEM text. */
export type AcmImport = {
  certificate: string
  privateKey: string
  chain?: string
  /** The imported certificate to replace, keeping its ARN. */
  arn?: string
}

/** What ExportCertificate returns: the certificate, its chain and the encrypted private key. */
export type AcmExport = { certificate: string; chain?: string; privateKey: string }

/** A certificate's PEM text and its chain of trust. */
export type AcmCertificatePem = { certificate: string; chain?: string }

export type AcmTag = { key: string; value: string }

/** Every status, since ListCertificates leaves some out unless asked; the list's filter offers each. */
export const acmStatuses: ACM.CertificateStatus[] = [
  "PENDING_VALIDATION",
  "ISSUED",
  "INACTIVE",
  "EXPIRED",
  "VALIDATION_TIMED_OUT",
  "REVOKED",
  "FAILED",
]

/** Every key type, since ListCertificates lists only RSA keys unless asked. */
const acmKeyTypes: ACM.KeyAlgorithm[] = [
  "RSA_1024",
  "RSA_2048",
  "RSA_3072",
  "RSA_4096",
  "EC_prime256v1",
  "EC_secp384r1",
  "EC_secp521r1",
]

/** PEM text as base64 of its bytes, the way the engine takes a blob. */
function acmPemBase64(pem: string): string {
  const bytes = new TextEncoder().encode(pem.trim())
  let binary = ""
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

/** The ARN ACM answered a request or an import with; throws when it gave none. */
function acmIssuedArn(arn: string | undefined, what: string): string {
  if (!arn) {
    throw new Error(`ACM returned no certificate ARN for ${what}`)
  }
  return arn
}

export const acm = {
  /** Every certificate, whatever its status or key type, sorted by domain. */
  listCertificates: async (where: RegionParams): Promise<AcmCertificate[]> => {
    const certificates: AcmCertificate[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<ACM.ListCertificatesRequest, ACM.ListCertificatesResponse>(
        where,
        "acm",
        "ListCertificates",
        {
          CertificateStatuses: acmStatuses,
          Includes: { keyTypes: acmKeyTypes },
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const summary of output.CertificateSummaryList ?? []) {
        certificates.push(acmCertificate(summary))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return certificates.sort((a, b) => a.domain.localeCompare(b.domain))
  },

  /** One certificate, by its ID; its ARN comes from the list. */
  describeCertificate: async (where: RegionParams, id: string): Promise<AcmCertificateDetails> => {
    const certificates = await acm.listCertificates(where)
    const listed = certificates.find((c) => c.id === id)
    if (!listed) {
      throw new Error(`No certificate with ID ${id} on ${whereText(where)}.`)
    }
    const output = await sdkCall<ACM.DescribeCertificateRequest, ACM.DescribeCertificateResponse>(
      where,
      "acm",
      "DescribeCertificate",
      { CertificateArn: listed.arn },
    )
    const c = output.Certificate
    if (!c) {
      throw new Error(`ACM described no certificate for ${listed.arn}`)
    }
    return acmCertificateDetails(c)
  },

  /** Requests a public certificate validated by DNS; resolves to its ID. */
  requestCertificate: async (where: RegionParams, request: AcmNewCertificate): Promise<string> => {
    const output = await sdkCall<ACM.RequestCertificateRequest, ACM.RequestCertificateResponse>(
      where,
      "acm",
      "RequestCertificate",
      {
        DomainName: request.domain,
        ValidationMethod: "DNS",
        KeyAlgorithm: request.keyAlgorithm,
        ...(request.exportable ? { Options: { Export: "ENABLED" } } : {}),
        ...(request.alternativeNames.length > 0
          ? { SubjectAlternativeNames: request.alternativeNames }
          : {}),
      },
    )
    return arnName(acmIssuedArn(output.CertificateArn, request.domain))
  },

  /** Imports a certificate and its private key; resolves to its ID. */
  importCertificate: async (where: RegionParams, pems: AcmImport): Promise<string> => {
    const output = await sdkCall<ACM.ImportCertificateRequest, ACM.ImportCertificateResponse>(
      where,
      "acm",
      "ImportCertificate",
      {
        Certificate: acmPemBase64(pems.certificate),
        PrivateKey: acmPemBase64(pems.privateKey),
        ...(pems.chain ? { CertificateChain: acmPemBase64(pems.chain) } : {}),
        ...(pems.arn ? { CertificateArn: pems.arn } : {}),
      },
    )
    return arnName(acmIssuedArn(output.CertificateArn, "the imported certificate"))
  },

  /** Deletes a certificate; ACM refuses while an AWS resource uses it. */
  deleteCertificate: (where: RegionParams, arn: string) =>
    sdkCall<ACM.DeleteCertificateRequest, object>(where, "acm", "DeleteCertificate", {
      CertificateArn: arn,
    }),

  /** The certificate and its chain as PEM text; ACM refuses until it's issued. */
  getCertificatePem: async (where: RegionParams, arn: string): Promise<AcmCertificatePem> => {
    const output = await sdkCall<ACM.GetCertificateRequest, ACM.GetCertificateResponse>(
      where,
      "acm",
      "GetCertificate",
      { CertificateArn: arn },
    )
    return {
      certificate: output.Certificate ?? "",
      chain: output.CertificateChain ?? undefined,
    }
  },

  /**
   * The certificate, its chain and its private key, the key encrypted with the
   * passphrase; only for a certificate requested with export allowed.
   */
  exportCertificate: async (
    where: RegionParams,
    arn: string,
    passphrase: string,
  ): Promise<AcmExport> => {
    const output = await sdkCall<ACM.ExportCertificateRequest, ACM.ExportCertificateResponse>(
      where,
      "acm",
      "ExportCertificate",
      { CertificateArn: arn, Passphrase: acmPemBase64(passphrase) },
    )
    return {
      certificate: output.Certificate ?? "",
      chain: output.CertificateChain ?? undefined,
      privateKey: output.PrivateKey ?? "",
    }
  },

  /** Renews a private certificate; AWS renews public ones on its own. */
  renewCertificate: (where: RegionParams, arn: string) =>
    sdkCall<ACM.RenewCertificateRequest, object>(where, "acm", "RenewCertificate", {
      CertificateArn: arn,
    }),

  /** A certificate's tags, sorted by key. */
  listTags: async (where: RegionParams, arn: string): Promise<AcmTag[]> => {
    const output = await sdkCall<
      ACM.ListTagsForCertificateRequest,
      ACM.ListTagsForCertificateResponse
    >(where, "acm", "ListTagsForCertificate", { CertificateArn: arn })
    return acmTags(output.Tags ?? [])
  },

  /** Adds a tag, or changes the value of the one with the same key. */
  addTag: (where: RegionParams, arn: string, tag: AcmTag) =>
    sdkCall<ACM.AddTagsToCertificateRequest, object>(where, "acm", "AddTagsToCertificate", {
      CertificateArn: arn,
      Tags: [{ Key: tag.key, Value: tag.value }],
    }),

  /** Removes a tag by its key, whatever its value. */
  removeTag: (where: RegionParams, arn: string, key: string) =>
    sdkCall<ACM.RemoveTagsFromCertificateRequest, object>(
      where,
      "acm",
      "RemoveTagsFromCertificate",
      { CertificateArn: arn, Tags: [{ Key: key }] },
    ),

  /**
   * Adds each DNS validation record to the instance's public Route 53 hosted
   * zone that answers for its name, which is where the emulator looks for
   * them. Resolves to the zones' names; fails when a record has no such zone.
   */
  publishValidationRecords: async (
    where: RegionParams,
    certificate: AcmCertificateDetails,
    createZones = false,
  ): Promise<string[]> => {
    let zones = await route53.listHostedZones(where)
    if (createZones) {
      const missing = zonesToCreate(
        certificate.validations.flatMap((v) =>
          v.record ? [{ domain: v.domain, record: v.record }] : [],
        ),
        zones,
      )
      for (const name of missing) {
        await route53.createHostedZone(where, { name, comment: "For ACM validation" })
      }
      if (missing.length > 0) zones = await route53.listHostedZones(where)
    }
    // A wildcard and its parent name share one record, so each is added once.
    const unique = acmValidationRecords(certificate.validations)
    // Every record finds its zone before any is added, so a missing zone adds nothing.
    const placed: { record: AcmValidationRecord; zone: HostedZone }[] = []
    for (const record of unique) {
      const zone = acmZoneForRecord(zones, record.name)
      if (!zone) {
        throw new Error(
          `No public Route 53 hosted zone on ${whereText(where, "route53")} answers for ${record.name}`,
        )
      }
      placed.push({ record, zone })
    }
    const used: string[] = []
    for (const { record, zone } of placed) {
      await route53.upsertRecord(where, zone.id, {
        name: record.name,
        type: "CNAME",
        ttl: 300,
        values: [record.value],
      })
      if (!used.includes(zone.name)) {
        used.push(zone.name)
      }
    }
    return used
  },
}
