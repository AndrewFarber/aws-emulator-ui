// SES: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import { route53 } from "../route53/client"
import type { SESv2 } from "../sdk"
import {
  toAccount,
  toIdentity,
  toIdentityDetails,
  toSuppressedDestination,
  zoneForDomain,
} from "./map"

/** What an email identity is: one address, or a whole domain. */
export type SesIdentityType = "EMAIL_ADDRESS" | "DOMAIN" | "MANAGED_DOMAIN"

/** An email identity as the list shows it. */
export type SesIdentity = {
  name: string
  type: SesIdentityType
  /** PENDING, SUCCESS, FAILED, TEMPORARY_FAILURE or NOT_STARTED. */
  verificationStatus: string
  sendingEnabled: boolean
}

/** One Easy DKIM CNAME record a domain's owner publishes so SES can verify it. */
export type SesDkimRecord = { name: string; value: string }

/** One email identity, with what its verification is waiting on. */
export type SesIdentityDetails = {
  name: string
  type: SesIdentityType
  verificationStatus: string
  verifiedForSending: boolean
  /** Why the last search for the identity's DNS records failed, if it did. */
  verificationError?: string
  lastChecked?: string
  dkimStatus: string
  dkimSigningEnabled: boolean
  /** The CNAME records to add to the domain's DNS; empty for an address. */
  dkimRecords: SesDkimRecord[]
  mailFromDomain?: string
  mailFromStatus?: string
  /** Policy name to policy document (JSON). */
  policies: Record<string, string>
}

/** A Simple (not raw, not templated) email to send. */
export type SesEmail = {
  from: string
  to: string[]
  subject: string
  text: string
  html?: string
}

/** The account's sending limits and switches. */
export type SesAccount = {
  sendingEnabled: boolean
  productionAccessEnabled: boolean
  /** The review of a production access request: PENDING, GRANTED, DENIED or FAILED. */
  productionAccessReview?: string
  enforcementStatus: string
  max24HourSend: number
  maxSendRate: number
  sentLast24Hours: number
  /** BOUNCE and COMPLAINT: why SES adds an address to the suppression list on its own. */
  suppressedReasons: string[]
}

/** Why an address is on the account's suppression list. */
export const sesSuppressionReasons = ["BOUNCE", "COMPLAINT"] as const

export type SesSuppressionReason = (typeof sesSuppressionReasons)[number]

/** An address SES won't send to. */
export type SesSuppressedDestination = {
  email: string
  reason: string
  updated: string
}

export const ses = {
  /** Every email identity, sorted by name. */
  listIdentities: async (instance: string): Promise<SesIdentity[]> => {
    const identities: SesIdentity[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SESv2.ListEmailIdentitiesRequest,
        SESv2.ListEmailIdentitiesResponse
      >(instance, "sesv2", "ListEmailIdentities", { ...(token ? { NextToken: token } : {}) })
      for (const i of output.EmailIdentities ?? []) {
        identities.push(toIdentity(i))
      }
      token = output.NextToken
    } while (token)
    return identities.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One email identity, by its address or domain. */
  getIdentity: async (instance: string, identity: string): Promise<SesIdentityDetails> => {
    const output = await sdkCall<SESv2.GetEmailIdentityRequest, SESv2.GetEmailIdentityResponse>(
      instance,
      "sesv2",
      "GetEmailIdentity",
      { EmailIdentity: identity },
    )
    return toIdentityDetails(identity, output)
  },

  /** Starts verifying an email address or a domain. */
  createIdentity: (instance: string, identity: string) =>
    sdkCall<SESv2.CreateEmailIdentityRequest, SESv2.CreateEmailIdentityResponse>(
      instance,
      "sesv2",
      "CreateEmailIdentity",
      { EmailIdentity: identity },
    ),

  /** Deletes an email identity. */
  deleteIdentity: (instance: string, identity: string) =>
    sdkCall<SESv2.DeleteEmailIdentityRequest, SESv2.DeleteEmailIdentityResponse>(
      instance,
      "sesv2",
      "DeleteEmailIdentity",
      { EmailIdentity: identity },
    ),

  /**
   * Adds a domain's DKIM CNAME records to the instance's Route 53 hosted zone
   * that answers for it, which is where the emulator looks for them. Resolves
   * to the zone's name; fails when there is no such zone.
   */
  publishDkimRecords: async (instance: string, identity: SesIdentityDetails): Promise<string> => {
    const zones = await route53.listHostedZones(instance)
    const zone = zoneForDomain(zones, identity.name)
    if (!zone) {
      throw new Error(`No Route 53 hosted zone on ${instance} answers for ${identity.name}.`)
    }
    for (const record of identity.dkimRecords) {
      await route53.upsertRecord(instance, zone.id, {
        name: record.name,
        type: "CNAME",
        ttl: 300,
        values: [record.value],
      })
    }
    return zone.name
  },

  /** Sends a Simple email and resolves to the message ID SES assigned. */
  sendEmail: async (instance: string, email: SesEmail): Promise<string> => {
    const output = await sdkCall<SESv2.SendEmailRequest, SESv2.SendEmailResponse>(
      instance,
      "sesv2",
      "SendEmail",
      {
        FromEmailAddress: email.from,
        Destination: { ToAddresses: email.to },
        Content: {
          Simple: {
            Subject: { Data: email.subject },
            Body: {
              Text: { Data: email.text },
              ...(email.html ? { Html: { Data: email.html } } : {}),
            },
          },
        },
      },
    )
    return output.MessageId ?? ""
  },

  /** The account's sending limits and switches. */
  getAccount: async (instance: string): Promise<SesAccount> => {
    const output = await sdkCall<SESv2.GetAccountRequest, SESv2.GetAccountResponse>(
      instance,
      "sesv2",
      "GetAccount",
      {},
    )
    return toAccount(output)
  },

  /** Asks to leave the sandbox, so mail can go to addresses that aren't verified identities. */
  requestProductionAccess: (instance: string) =>
    sdkCall<SESv2.PutAccountDetailsRequest, SESv2.PutAccountDetailsResponse>(
      instance,
      "sesv2",
      "PutAccountDetails",
      {
        MailType: "TRANSACTIONAL",
        WebsiteURL: "https://example.com",
        UseCaseDescription: "Testing against a local emulator.",
        ProductionAccessEnabled: true,
      },
    ),

  /** Every address on the account's suppression list, newest first. */
  listSuppressedDestinations: async (instance: string): Promise<SesSuppressedDestination[]> => {
    const destinations: SesSuppressedDestination[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SESv2.ListSuppressedDestinationsRequest,
        SESv2.ListSuppressedDestinationsResponse
      >(instance, "sesv2", "ListSuppressedDestinations", { ...(token ? { NextToken: token } : {}) })
      for (const d of output.SuppressedDestinationSummaries ?? []) {
        destinations.push(toSuppressedDestination(d))
      }
      token = output.NextToken
    } while (token)
    return destinations.sort((a, b) => b.updated.localeCompare(a.updated))
  },

  /** Adds an address to the suppression list, or changes its reason. */
  putSuppressedDestination: (instance: string, email: string, reason: SesSuppressionReason) =>
    sdkCall<SESv2.PutSuppressedDestinationRequest, SESv2.PutSuppressedDestinationResponse>(
      instance,
      "sesv2",
      "PutSuppressedDestination",
      { EmailAddress: email, Reason: reason },
    ),

  /** Removes an address from the suppression list. */
  deleteSuppressedDestination: (instance: string, email: string) =>
    sdkCall<SESv2.DeleteSuppressedDestinationRequest, SESv2.DeleteSuppressedDestinationResponse>(
      instance,
      "sesv2",
      "DeleteSuppressedDestination",
      { EmailAddress: email },
    ),
}
