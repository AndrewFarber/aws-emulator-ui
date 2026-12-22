// SES: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import { route53 } from "../route53/client"
import type { SESv2 } from "../sdk"
import {
  toAccount,
  toIdentity,
  toIdentityDetails,
  toSesEventDestination,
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

/** An email to send: a Simple message or a template with its data (not raw). */
export type SesEmail = {
  from: string
  to: string[]
  cc?: string[]
  bcc?: string[]
  configurationSet?: string
  /** A Simple message, or a template with its data (JSON). */
  content:
    | { kind: "simple"; subject: string; text: string; html?: string }
    | { kind: "template"; template: string; data: string }
}

/** An email template: its name and parts, each of which may use {{variables}}. */
export type SesTemplate = { name: string; subject: string; text: string; html: string }

/** A configuration set: whether it sends, and where its events go. */
export type SesConfigurationSet = {
  name: string
  sendingEnabled: boolean
  destinations: SesEventDestination[]
}

/** One of a configuration set's event destinations. */
export type SesEventDestination = {
  name: string
  enabled: boolean
  eventTypes: string[]
  /** Where events go: an SNS topic's ARN, an EventBridge bus's, a log group, … */
  target: string
  kind: "SNS" | "EventBridge" | "CloudWatch" | "Firehose" | "Pinpoint" | "Unknown"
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

  /** Sends an email (Simple or from a template) and resolves to the message ID SES assigned. */
  sendEmail: async (instance: string, email: SesEmail): Promise<string> => {
    const output = await sdkCall<SESv2.SendEmailRequest, SESv2.SendEmailResponse>(
      instance,
      "sesv2",
      "SendEmail",
      {
        FromEmailAddress: email.from,
        Destination: {
          ToAddresses: email.to,
          ...(email.cc?.length ? { CcAddresses: email.cc } : {}),
          ...(email.bcc?.length ? { BccAddresses: email.bcc } : {}),
        },
        ...(email.configurationSet ? { ConfigurationSetName: email.configurationSet } : {}),
        Content:
          email.content.kind === "template"
            ? {
                Template: {
                  TemplateName: email.content.template,
                  TemplateData: email.content.data,
                },
              }
            : {
                Simple: {
                  Subject: { Data: email.content.subject },
                  Body: {
                    Text: { Data: email.content.text },
                    ...(email.content.html ? { Html: { Data: email.content.html } } : {}),
                  },
                },
              },
      },
    )
    return output.MessageId ?? ""
  },

  /** Every email template's name, sorted. */
  listTemplates: async (instance: string): Promise<string[]> => {
    const names: string[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SESv2.ListEmailTemplatesRequest,
        SESv2.ListEmailTemplatesResponse
      >(instance, "sesv2", "ListEmailTemplates", {
        PageSize: 100,
        ...(token ? { NextToken: token } : {}),
      })
      for (const t of output.TemplatesMetadata ?? []) if (t.TemplateName) names.push(t.TemplateName)
      token = output.NextToken ?? undefined
    } while (token)
    return names.sort((a, b) => a.localeCompare(b))
  },

  getTemplate: async (instance: string, name: string): Promise<SesTemplate> => {
    const output = await sdkCall<SESv2.GetEmailTemplateRequest, SESv2.GetEmailTemplateResponse>(
      instance,
      "sesv2",
      "GetEmailTemplate",
      { TemplateName: name },
    )
    return {
      name: output.TemplateName ?? name,
      subject: output.TemplateContent?.Subject ?? "",
      text: output.TemplateContent?.Text ?? "",
      html: output.TemplateContent?.Html ?? "",
    }
  },

  /** Creates a template, or replaces the parts of the one with this name. */
  saveTemplate: async (instance: string, template: SesTemplate, exists: boolean) => {
    const content = {
      Subject: template.subject,
      Text: template.text,
      ...(template.html ? { Html: template.html } : {}),
    }
    if (exists) {
      await sdkCall<SESv2.UpdateEmailTemplateRequest, object>(
        instance,
        "sesv2",
        "UpdateEmailTemplate",
        {
          TemplateName: template.name,
          TemplateContent: content,
        },
      )
    } else {
      await sdkCall<SESv2.CreateEmailTemplateRequest, object>(
        instance,
        "sesv2",
        "CreateEmailTemplate",
        {
          TemplateName: template.name,
          TemplateContent: content,
        },
      )
    }
  },

  deleteTemplate: (instance: string, name: string) =>
    sdkCall<SESv2.DeleteEmailTemplateRequest, object>(instance, "sesv2", "DeleteEmailTemplate", {
      TemplateName: name,
    }),

  /** A template rendered with data, as the MIME message SES would send. */
  renderTemplate: async (instance: string, name: string, data: string): Promise<string> => {
    const output = await sdkCall<
      SESv2.TestRenderEmailTemplateRequest,
      SESv2.TestRenderEmailTemplateResponse
    >(instance, "sesv2", "TestRenderEmailTemplate", { TemplateName: name, TemplateData: data })
    return output.RenderedTemplate ?? ""
  },

  /** Every configuration set, with its sending switch and event destinations. */
  listConfigurationSets: async (instance: string): Promise<SesConfigurationSet[]> => {
    const names: string[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SESv2.ListConfigurationSetsRequest,
        SESv2.ListConfigurationSetsResponse
      >(instance, "sesv2", "ListConfigurationSets", { ...(token ? { NextToken: token } : {}) })
      names.push(...(output.ConfigurationSets ?? []))
      token = output.NextToken ?? undefined
    } while (token)
    const sets = await Promise.all(
      names.map(async (name) => {
        const set = await sdkCall<
          SESv2.GetConfigurationSetRequest,
          SESv2.GetConfigurationSetResponse
        >(instance, "sesv2", "GetConfigurationSet", { ConfigurationSetName: name })
        const destinations = await sdkCall<
          SESv2.GetConfigurationSetEventDestinationsRequest,
          SESv2.GetConfigurationSetEventDestinationsResponse
        >(instance, "sesv2", "GetConfigurationSetEventDestinations", { ConfigurationSetName: name })
        return {
          name,
          sendingEnabled: set.SendingOptions?.SendingEnabled ?? true,
          destinations: (destinations.EventDestinations ?? []).map(toSesEventDestination),
        }
      }),
    )
    return sets.sort((a, b) => a.name.localeCompare(b.name))
  },

  createConfigurationSet: (instance: string, name: string) =>
    sdkCall<SESv2.CreateConfigurationSetRequest, object>(
      instance,
      "sesv2",
      "CreateConfigurationSet",
      {
        ConfigurationSetName: name,
      },
    ),

  deleteConfigurationSet: (instance: string, name: string) =>
    sdkCall<SESv2.DeleteConfigurationSetRequest, object>(
      instance,
      "sesv2",
      "DeleteConfigurationSet",
      {
        ConfigurationSetName: name,
      },
    ),

  /** Pauses or resumes sending through a configuration set. */
  setConfigurationSetSending: (instance: string, name: string, enabled: boolean) =>
    sdkCall<SESv2.PutConfigurationSetSendingOptionsRequest, object>(
      instance,
      "sesv2",
      "PutConfigurationSetSendingOptions",
      { ConfigurationSetName: name, SendingEnabled: enabled },
    ),

  /** Adds an event destination that publishes the chosen events to an SNS topic. */
  addSnsDestination: (
    instance: string,
    set: string,
    destination: { name: string; topicArn: string; eventTypes: string[] },
  ) =>
    sdkCall<SESv2.CreateConfigurationSetEventDestinationRequest, object>(
      instance,
      "sesv2",
      "CreateConfigurationSetEventDestination",
      {
        ConfigurationSetName: set,
        EventDestinationName: destination.name,
        EventDestination: {
          Enabled: true,
          MatchingEventTypes: destination.eventTypes as SESv2.EventType[],
          SnsDestination: { TopicArn: destination.topicArn },
        },
      },
    ),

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
