// SES's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { HostedZone } from "../src/api/route53/client.ts"
import type { Jsonified, SESv2 } from "../src/api/sdk.ts"
import {
  dkimRecords,
  sesIdentityType,
  toAccount,
  toIdentity,
  toIdentityDetails,
  toSuppressedDestination,
  zoneForDomain,
} from "../src/api/ses/map.ts"

test("an identity's type is SES's, or guessed from an @ when SES gives none", () => {
  assert.equal(sesIdentityType("MANAGED_DOMAIN", "example.com"), "MANAGED_DOMAIN")
  assert.equal(sesIdentityType(undefined, "me@example.com"), "EMAIL_ADDRESS")
  assert.equal(sesIdentityType(undefined, "example.com"), "DOMAIN")
})

test("a domain gets one DKIM CNAME per token; an address gets none", () => {
  assert.deepEqual(dkimRecords("DOMAIN", "example.com", ["abc", "def"]), [
    { name: "abc._domainkey.example.com", value: "abc.dkim.amazonses.com" },
    { name: "def._domainkey.example.com", value: "def.dkim.amazonses.com" },
  ])
  assert.deepEqual(dkimRecords("EMAIL_ADDRESS", "me@example.com", ["abc"]), [])
})

test("a domain's zone is the longest that answers for it", () => {
  const zone = (name: string): HostedZone => ({
    id: name,
    name,
    comment: "",
    private: false,
    recordCount: 2,
  })
  const zones = [zone("example.com."), zone("mail.example.com.")]
  assert.equal(zoneForDomain(zones, "Mail.Example.com")?.name, "mail.example.com.")
  assert.equal(zoneForDomain(zones, "example.com")?.name, "example.com.")
  assert.equal(zoneForDomain(zones, "example.org"), undefined)
})

test("a listed identity keeps its type, status and sending", () => {
  const info: Jsonified<SESv2.IdentityInfo> = {
    IdentityType: "EMAIL_ADDRESS",
    IdentityName: "me@example.com",
    SendingEnabled: true,
    VerificationStatus: "SUCCESS",
  }
  assert.deepEqual(toIdentity(info), {
    name: "me@example.com",
    type: "EMAIL_ADDRESS",
    verificationStatus: "SUCCESS",
    sendingEnabled: true,
  })
  assert.deepEqual(toIdentity({ IdentityName: "example.com" }), {
    name: "example.com",
    type: "DOMAIN",
    verificationStatus: "",
    sendingEnabled: false,
  })
})

test("a domain's details list its DKIM records and policies", () => {
  const output: Jsonified<SESv2.GetEmailIdentityResponse> = {
    IdentityType: "DOMAIN",
    VerifiedForSendingStatus: false,
    VerificationStatus: "PENDING",
    VerificationInfo: { ErrorType: "HOST_NOT_FOUND", LastCheckedTimestamp: "2026-12-17T10:00:00Z" },
    DkimAttributes: { SigningEnabled: true, Status: "PENDING", Tokens: ["abc"] },
    MailFromAttributes: {
      MailFromDomain: "bounce.example.com",
      MailFromDomainStatus: "PENDING",
      BehaviorOnMxFailure: "USE_DEFAULT_VALUE",
    },
    Policies: { send: '{"Version":"2012-10-17"}' },
  }
  assert.deepEqual(toIdentityDetails("example.com", output), {
    name: "example.com",
    type: "DOMAIN",
    verificationStatus: "PENDING",
    verifiedForSending: false,
    verificationError: "HOST_NOT_FOUND",
    lastChecked: "2026-12-17T10:00:00Z",
    dkimStatus: "PENDING",
    dkimSigningEnabled: true,
    dkimRecords: [{ name: "abc._domainkey.example.com", value: "abc.dkim.amazonses.com" }],
    mailFromDomain: "bounce.example.com",
    mailFromStatus: "PENDING",
    policies: { send: '{"Version":"2012-10-17"}' },
  })
})

test("an address's details with nothing optional set", () => {
  assert.deepEqual(toIdentityDetails("me@example.com", {}), {
    name: "me@example.com",
    type: "EMAIL_ADDRESS",
    verificationStatus: "",
    verifiedForSending: false,
    verificationError: undefined,
    lastChecked: undefined,
    dkimStatus: "",
    dkimSigningEnabled: false,
    dkimRecords: [],
    mailFromDomain: undefined,
    mailFromStatus: undefined,
    policies: {},
  })
})

test("the account's limits, with the emulator's -0 sent count as 0", () => {
  const output: Jsonified<SESv2.GetAccountResponse> = {
    SendingEnabled: true,
    ProductionAccessEnabled: false,
    EnforcementStatus: "HEALTHY",
    SendQuota: { Max24HourSend: 200, MaxSendRate: 1, SentLast24Hours: -0 },
    SuppressionAttributes: { SuppressedReasons: ["BOUNCE", "COMPLAINT"] },
    Details: { ReviewDetails: { Status: "PENDING", CaseId: "case-1" } },
  }
  const account = toAccount(output)
  assert.deepEqual(account, {
    sendingEnabled: true,
    productionAccessEnabled: false,
    productionAccessReview: "PENDING",
    enforcementStatus: "HEALTHY",
    max24HourSend: 200,
    maxSendRate: 1,
    sentLast24Hours: 0,
    suppressedReasons: ["BOUNCE", "COMPLAINT"],
  })
  assert.ok(Object.is(account.sentLast24Hours, 0))
})

test("an account with nothing optional set", () => {
  assert.deepEqual(toAccount({}), {
    sendingEnabled: false,
    productionAccessEnabled: false,
    productionAccessReview: undefined,
    enforcementStatus: "",
    max24HourSend: 0,
    maxSendRate: 0,
    sentLast24Hours: 0,
    suppressedReasons: [],
  })
})

test("a suppressed destination keeps its address, reason and time", () => {
  const summary: Jsonified<SESv2.SuppressedDestinationSummary> = {
    EmailAddress: "bounce@simulator.amazonses.com",
    Reason: "BOUNCE",
    LastUpdateTime: "2026-12-17T10:00:00.000Z",
  }
  assert.deepEqual(toSuppressedDestination(summary), {
    email: "bounce@simulator.amazonses.com",
    reason: "BOUNCE",
    updated: "2026-12-17T10:00:00.000Z",
  })
})
