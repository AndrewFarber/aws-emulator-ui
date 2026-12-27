// SES: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { HostedZone } from "../route53/client"
import type { Jsonified, SESv2 } from "../sdk"
import type {
  SesAccount,
  SesDkimRecord,
  SesEventDestination,
  SesIdentity,
  SesIdentityDetails,
  SesIdentityType,
  SesSuppressedDestination,
} from "./client"

/**
 * An identity's type. SES always gives one; should it not, an identity with
 * an @ is an address and any other a domain.
 */
export function sesIdentityType(
  type: SesIdentityType | undefined,
  identity: string,
): SesIdentityType {
  if (type) {
    return type
  }
  return identity.includes("@") ? "EMAIL_ADDRESS" : "DOMAIN"
}

/** The CNAME records Easy DKIM asks a domain to publish, one per token. */
export function dkimRecords(
  type: SesIdentityType,
  domain: string,
  tokens: string[],
): SesDkimRecord[] {
  // An address shares its domain's DKIM setup; its records belong to the domain's page.
  if (type === "EMAIL_ADDRESS") {
    return []
  }
  return tokens.map((token) => ({
    name: `${token}._domainkey.${domain}`,
    value: `${token}.dkim.amazonses.com`,
  }))
}

/** The hosted zone that answers for a domain: the one with the longest matching name. */
export function zoneForDomain(zones: HostedZone[], domain: string): HostedZone | undefined {
  const name = `${domain.toLowerCase()}.`
  const matching = zones.filter((z) => name === z.name || name.endsWith(`.${z.name}`))
  return matching.sort((a, b) => b.name.length - a.name.length)[0]
}

/** One identity, as ListEmailIdentities lists it. */
export function toIdentity(i: Jsonified<SESv2.IdentityInfo>): SesIdentity {
  const name = i.IdentityName ?? ""
  return {
    name,
    type: sesIdentityType(i.IdentityType, name),
    verificationStatus: i.VerificationStatus ?? "",
    sendingEnabled: i.SendingEnabled ?? false,
  }
}

/** One identity, from GetEmailIdentity's output. */
export function toIdentityDetails(
  identity: string,
  output: Jsonified<SESv2.GetEmailIdentityResponse>,
): SesIdentityDetails {
  const type = sesIdentityType(output.IdentityType, identity)
  const tokens = output.DkimAttributes?.Tokens ?? []
  return {
    name: identity,
    type,
    verificationStatus: output.VerificationStatus ?? "",
    verifiedForSending: output.VerifiedForSendingStatus ?? false,
    verificationError: output.VerificationInfo?.ErrorType || undefined,
    lastChecked: output.VerificationInfo?.LastCheckedTimestamp,
    dkimStatus: output.DkimAttributes?.Status ?? "",
    dkimSigningEnabled: output.DkimAttributes?.SigningEnabled ?? false,
    dkimRecords: dkimRecords(type, identity, tokens),
    mailFromDomain: output.MailFromAttributes?.MailFromDomain,
    mailFromStatus: output.MailFromAttributes?.MailFromDomainStatus || undefined,
    policies: output.Policies ?? {},
  }
}

/** The account's sending limits and switches, from GetAccount's output. */
export function toAccount(output: Jsonified<SESv2.GetAccountResponse>): SesAccount {
  return {
    sendingEnabled: output.SendingEnabled ?? false,
    productionAccessEnabled: output.ProductionAccessEnabled ?? false,
    productionAccessReview: output.Details?.ReviewDetails?.Status,
    enforcementStatus: output.EnforcementStatus ?? "",
    max24HourSend: output.SendQuota?.Max24HourSend ?? 0,
    maxSendRate: output.SendQuota?.MaxSendRate ?? 0,
    // Math.abs: the emulator reports a fresh account's count as -0.
    sentLast24Hours: Math.abs(output.SendQuota?.SentLast24Hours ?? 0),
    suppressedReasons: output.SuppressionAttributes?.SuppressedReasons ?? [],
  }
}

/** One address on the suppression list, as ListSuppressedDestinations lists it. */
export function toSuppressedDestination(
  d: Jsonified<SESv2.SuppressedDestinationSummary>,
): SesSuppressedDestination {
  return {
    email: d.EmailAddress ?? "",
    reason: d.Reason ?? "",
    updated: d.LastUpdateTime ?? "",
  }
}

/** One event destination, with where it sends. */
export function toSesEventDestination(d: Jsonified<SESv2.EventDestination>): SesEventDestination {
  let kind: SesEventDestination["kind"] = "Unknown"
  let target = ""
  if (d.SnsDestination?.TopicArn) {
    kind = "SNS"
    target = d.SnsDestination.TopicArn
  } else if (d.EventBridgeDestination?.EventBusArn) {
    kind = "EventBridge"
    target = d.EventBridgeDestination.EventBusArn
  } else if (d.CloudWatchDestination) {
    kind = "CloudWatch"
    target = (d.CloudWatchDestination.DimensionConfigurations ?? [])
      .map((c) => c.DimensionName ?? "")
      .join(", ")
  } else if (d.KinesisFirehoseDestination?.DeliveryStreamArn) {
    kind = "Firehose"
    target = d.KinesisFirehoseDestination.DeliveryStreamArn
  } else if (d.PinpointDestination?.ApplicationArn) {
    kind = "Pinpoint"
    target = d.PinpointDestination.ApplicationArn
  }
  return {
    name: d.Name ?? "",
    enabled: d.Enabled ?? false,
    eventTypes: d.MatchingEventTypes ?? [],
    target,
    kind,
  }
}
