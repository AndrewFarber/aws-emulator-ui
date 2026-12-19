// ACM's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { AcmDomainValidation } from "../src/api/acm/client.ts"
import {
  acmCertificate,
  acmCertificateDetails,
  acmCertificateId,
  acmTags,
  acmValidationRecords,
  acmZoneForRecord,
} from "../src/api/acm/map.ts"
import type { HostedZone } from "../src/api/route53/client.ts"
import type { ACM, Jsonified } from "../src/api/sdk.ts"

const arn = "arn:aws:acm:us-east-1:000000000000:certificate/9f2b6a1c-4e1d-4c3e-8d6b-2f1e0a9b7c5d"

test("a certificate's ID is the last part of its ARN", () => {
  assert.equal(acmCertificateId(arn), "9f2b6a1c-4e1d-4c3e-8d6b-2f1e0a9b7c5d")
})

test("a list entry keeps its domain, status, type and expiry", () => {
  const summary: Jsonified<ACM.CertificateSummary> = {
    CertificateArn: arn,
    DomainName: "example.com",
    Status: "ISSUED",
    Type: "AMAZON_ISSUED",
    InUse: true,
    NotAfter: "2027-12-17T00:00:00.000Z",
  }
  assert.deepEqual(acmCertificate(summary), {
    arn,
    id: "9f2b6a1c-4e1d-4c3e-8d6b-2f1e0a9b7c5d",
    domain: "example.com",
    status: "ISSUED",
    type: "AMAZON_ISSUED",
    inUse: true,
    notAfter: "2027-12-17T00:00:00.000Z",
    keyAlgorithm: undefined,
  })
})

test("a list entry missing its optional members maps to empty values", () => {
  assert.deepEqual(acmCertificate({}), {
    arn: "",
    id: "",
    domain: "",
    status: "",
    type: "",
    inUse: false,
    notAfter: undefined,
    keyAlgorithm: undefined,
  })
})

test("a described certificate is in use when it names resources, with its validations", () => {
  const detail: Jsonified<ACM.CertificateDetail> = {
    CertificateArn: arn,
    DomainName: "example.com",
    SubjectAlternativeNames: ["example.com", "*.example.com"],
    Status: "PENDING_VALIDATION",
    Type: "AMAZON_ISSUED",
    KeyAlgorithm: "RSA_2048",
    Issuer: "Amazon",
    CreatedAt: "2026-12-17T10:00:00.000Z",
    FailureReason: undefined,
    RenewalEligibility: "INELIGIBLE",
    InUseBy: ["arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/web/1"],
    DomainValidationOptions: [
      {
        DomainName: "example.com",
        ValidationMethod: "DNS",
        ValidationStatus: "PENDING_VALIDATION",
        ResourceRecord: {
          Name: "_a1b2.example.com.",
          Type: "CNAME",
          Value: "_c3d4.acm-validations.aws.",
        },
      },
      { DomainName: "*.example.com", ValidationMethod: "DNS" },
    ],
  }
  assert.deepEqual(acmCertificateDetails(detail), {
    arn,
    id: "9f2b6a1c-4e1d-4c3e-8d6b-2f1e0a9b7c5d",
    domain: "example.com",
    status: "PENDING_VALIDATION",
    type: "AMAZON_ISSUED",
    inUse: true,
    notAfter: undefined,
    alternativeNames: ["example.com", "*.example.com"],
    keyAlgorithm: "RSA_2048",
    issuer: "Amazon",
    serial: undefined,
    notBefore: undefined,
    created: "2026-12-17T10:00:00.000Z",
    issued: undefined,
    imported: undefined,
    failureReason: undefined,
    renewalEligibility: "INELIGIBLE",
    inUseBy: ["arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/web/1"],
    subject: undefined,
    signatureAlgorithm: undefined,
    keyUsages: [],
    extendedKeyUsages: [],
    exportable: false,
    validations: [
      {
        domain: "example.com",
        method: "DNS",
        status: "PENDING_VALIDATION",
        record: {
          name: "_a1b2.example.com.",
          type: "CNAME",
          value: "_c3d4.acm-validations.aws.",
        },
      },
      { domain: "*.example.com", method: "DNS", status: "", record: undefined },
    ],
  })
})

test("a described certificate naming no resources isn't in use", () => {
  const details = acmCertificateDetails({ CertificateArn: arn })
  assert.equal(details.inUse, false)
  assert.deepEqual(details.inUseBy, [])
  assert.deepEqual(details.validations, [])
})

test("tags are sorted by key", () => {
  const tags = acmTags([{ Key: "team", Value: "web" }, { Key: "env", Value: "dev" }, { Key: "x" }])
  assert.deepEqual(tags, [
    { key: "env", value: "dev" },
    { key: "team", value: "web" },
    { key: "x", value: "" },
  ])
})

test("validation records are listed once each, without validations that have none", () => {
  const record = { name: "_a1b2.example.com.", type: "CNAME", value: "_c3d4.acm-validations.aws." }
  const validations: AcmDomainValidation[] = [
    { domain: "example.com", method: "DNS", status: "PENDING_VALIDATION", record },
    { domain: "*.example.com", method: "DNS", status: "PENDING_VALIDATION", record },
    { domain: "other.example.com", method: "EMAIL", status: "PENDING_VALIDATION" },
  ]
  assert.deepEqual(acmValidationRecords(validations), [record])
})

test("a record's zone is the longest public zone that answers for it", () => {
  const zone = (name: string, isPrivate: boolean): HostedZone => ({
    id: name,
    name,
    comment: "",
    private: isPrivate,
    recordCount: 2,
  })
  const zones = [
    zone("example.com.", false),
    zone("dev.example.com.", false),
    zone("api.dev.example.com.", true),
  ]
  assert.equal(acmZoneForRecord(zones, "_a1b2.API.dev.example.com.")?.name, "dev.example.com.")
  assert.equal(acmZoneForRecord(zones, "_a1b2.example.com")?.name, "example.com.")
  assert.equal(acmZoneForRecord(zones, "_a1b2.example.org."), undefined)
})

test("a described certificate's subject, signature, usages and export option", () => {
  const details = acmCertificateDetails({
    CertificateArn: "arn:aws:acm:us-east-1:000000000000:certificate/abc",
    Subject: "CN=www.example.com",
    SignatureAlgorithm: "SHA256WITHECDSA",
    KeyUsages: [{ Name: "DIGITAL_SIGNATURE" }, { Name: "KEY_ENCIPHERMENT" }],
    ExtendedKeyUsages: [{ Name: "TLS_WEB_SERVER_AUTHENTICATION", OID: "1.3.6.1.5.5.7.3.1" }],
    Options: { Export: "ENABLED" },
  })
  assert.equal(details.subject, "CN=www.example.com")
  assert.equal(details.signatureAlgorithm, "SHA256WITHECDSA")
  assert.deepEqual(details.keyUsages, ["DIGITAL_SIGNATURE", "KEY_ENCIPHERMENT"])
  assert.deepEqual(details.extendedKeyUsages, ["TLS_WEB_SERVER_AUTHENTICATION"])
  assert.equal(details.exportable, true)
})
