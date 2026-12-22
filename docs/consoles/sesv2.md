# SES console (`sesv2`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Business Applications · Custom console: Identities
(`/ses/identities`: list, create, delete), an identity's page (`/ses/identities/$identity`:
verification, DKIM records with "Add the records to Route 53", policies, send a test email:
Simple or from a template, CC, BCC, a configuration set, the mailbox simulator), Sending
(`/ses/sent`: the account's limits and production access, and the suppression list),
Templates (`/ses/templates`: list, create, edit, render with data, delete) and Configuration
sets (`/ses/configuration-sets`: pause or resume, event destinations, add an SNS destination,
create, delete)

## Research

### Model

117 operations, 106 implemented (restJson1, API 2019-09-27). The model binds no model
resources; everything is addressed by name (an identity by its address or domain, a template,
a configuration set, a contact list), and tags by ARN.

The nouns that matter for a console:

- EmailIdentity: `CreateEmailIdentity` (with `Tags`, `DkimSigningAttributes`,
  `ConfigurationSetName`), `ListEmailIdentities` (paginated), `GetEmailIdentity` (status,
  DKIM tokens, MAIL FROM, feedback forwarding, policies, default configuration set, tags),
  `DeleteEmailIdentity`
- An identity's settings: `PutEmailIdentityDkimAttributes` (signing on or off),
  `PutEmailIdentityMailFromAttributes`, `PutEmailIdentityFeedbackAttributes`,
  `PutEmailIdentityConfigurationSetAttributes`; policies through
  `Create/Update/DeleteEmailIdentityPolicy` and `GetEmailIdentityPolicies`
- Email: `SendEmail` (`Content` is one of `Simple`, `Raw` or `Template`; with
  `ConfigurationSetName`, `EmailTags`, `ListManagementOptions`), `SendBulkEmail`
- EmailTemplate: `Create/Get/List/Update/DeleteEmailTemplate`, and `TestRenderEmailTemplate`
  (the MIME message a template and its data make)
- ConfigurationSet: `Create/Get/List/Update/DeleteConfigurationSet`, its options
  (`PutConfigurationSetSendingOptions`, `…SuppressionOptions`, `…ReputationOptions`,
  `…DeliveryOptions`, `…VdmOptions`), and its event destinations
  (`Create/Update/DeleteConfigurationSetEventDestination`,
  `GetConfigurationSetEventDestinations`): where SES publishes send, delivery, bounce,
  complaint and other events (SNS, EventBridge, CloudWatch, Firehose, Pinpoint)
- SuppressedDestination: `Put/Get/Delete/ListSuppressedDestinations`, and the account's
  reasons (`PutAccountSuppressionAttributes`)
- Account: `GetAccount` (quota, sandbox, enforcement), `PutAccountDetails` (asks for
  production access), `PutAccountSendingAttributes` (sending on or off)
- ContactList and Contact: `Create/Get/List/Update/DeleteContactList` (with topics) and
  `Create/Get/List/Update/DeleteContact` (per-topic preferences, `UnsubscribeAll`)
- MessageInsight: `GetMessageInsights`, by a message ID: its from address, subject, tags and
  per-recipient events. It is implemented, and it is the only operation that reads back a sent
  message (see Probe: whether the emulator records anything for it).
- Tags: `TagResource`, `UntagResource`, `ListTagsForResource`

The other nouns are production matters: dedicated IPs and pools, VDM, reputation entities,
tenants, multi-region endpoints, import and export jobs, recommendations, custom verification
email templates, S/MIME certificates, pricing and delivery attributes, blacklist reports and
`GetEmailAddressInsights`.

Not implemented: `CreateDeliverabilityTestReport`, `GetDeliverabilityTestReport`,
`ListDeliverabilityTestReports`, `GetDeliverabilityDashboardOptions`,
`PutDeliverabilityDashboardOption`, `GetDomainDeliverabilityCampaign`,
`ListDomainDeliverabilityCampaigns`, `GetDomainStatisticsReport`,
`PutConfigurationSetArchivingOptions`, `PutConfigurationSetTrackingOptions` and
`PutEmailIdentityDkimSigningAttributes`. A console would want only the last two, and only at
the edges: a configuration set's custom tracking domain, and changing an identity to Bring Your
Own DKIM after it's created (CreateEmailIdentity can still set it at create). No page may
depend on them.

Resource types: `AWS::SES::EmailIdentity`, `ConfigurationSet`,
`ConfigurationSetEventDestination`, `ContactList`, `DedicatedIpPool`, `MultiRegionEndpoint`,
`Tenant` and `VdmAttributes` are created. `AWS::SES::Template` is **not created**, so a stack
that defines a template leaves the Templates list empty (its deployment's result says so).
The digest also lists SES's receiving types (`ReceiptRule`, `ReceiptRuleSet`) and Mail
Manager's (`MailManager*`), which are created; they belong to the `ses` (v1) and `mailmanager`
services, both catalogued separately, so this console leaves them to their generic consoles.

### Console before iteration 2

Three pages, from `src/frontend/src/features/ses/` and `src/frontend/src/api/ses/`:

- **Identities** (`/ses/identities`): a table of identity, type, verification (a badge) and
  sending enabled, from `ListEmailIdentities` (all pages), polled every 3 s while one is
  pending; Create identity (one field, an address or a domain); Delete per row, confirmed.
- **An identity** (`/ses/identities/$identity`, `GetEmailIdentity`, polled while pending):
  type and verification badges; a note on how the emulator verifies (an address on its own
  after a few seconds; a domain once its DKIM CNAMEs are in a Route 53 hosted zone on the
  instance) with "Add the records to Route 53" (`ListHostedZones` and
  `ChangeResourceRecordSets` through the Route 53 client); Details (verification, verified for
  sending, last checked and its error, DKIM status and signing, MAIL FROM domain); the DKIM
  CNAME records; policies as JSON; "Send a test email"; Delete identity, confirmed.
- **Send a test email** (a dialog on the identity's page): From (the address, or
  `test@<domain>`), To (several), Subject, Text body, optional HTML body, as a `Simple` send;
  a sandbox warning; afterwards "Sent message <ID>".
- **Sending** (`/ses/sent`): the account from `GetAccount` (sent in the last 24 hours of the
  quota, rate, sending enabled, production access, enforcement status, automatic suppression
  reasons) with "Request production access" (`PutAccountDetails` with a fixed website and use
  case); the suppression list (`ListSuppressedDestinations`, all pages: address, reason,
  updated) with add (address and reason) and remove, confirmed.

What's missing or awkward, measured against the use cases below:

- **No way to see what was sent.** The send dialog shows a message ID once, then it's gone;
  the Sending page shows only a count. A person whose code sent a mail can't find it, its
  subject or its recipients. `GetMessageInsights` (implemented) is unused; whether the emulator
  answers it usefully is for the probe.
- **Templates: nothing.** No list, no editor, no test render (`TestRenderEmailTemplate`), no
  send with a template. After identities and sending, templates are the most used part of the
  API (see Usage), and `AWS::SES::Template` isn't created, so a person has to make them by
  hand.
- **Configuration sets and event destinations: nothing.** These are how a person watches a
  flow (send, then see the Delivery or Bounce event arrive in SNS, EventBridge or CloudWatch),
  and the CDK's `ConfigurationSet` and `addEventDestination` create them. The generic console
  reaches them, but without seeing where events go or linking to the SNS or EventBridge console.
- **Sending is narrow.** Only from an identity's page, only `Simple`: no Raw (attachments,
  headers), no template, no configuration set, no CC, BCC or Reply-To, no email tags, no
  shortcut to the mailbox simulator's addresses (bounce, complaint), no list management. No
  `SendBulkEmail`.
- **An identity is read-only.** MAIL FROM, DKIM signing, feedback forwarding, the default
  configuration set, policies and tags can't be changed, and the page doesn't show the default
  configuration set, feedback forwarding or tags at all. "Add the records to Route 53" adds the
  DKIM CNAMEs only, not MAIL FROM's MX and TXT records (AWS's console publishes both).
- **The account's switches are read-only**: sending enabled (`PutAccountSendingAttributes`)
  and the suppression reasons (`PutAccountSuppressionAttributes`) show but can't be changed,
  though both change what a test send does.
- **Contact lists and topics: nothing.** Rarer, but code that sends newsletters with
  `ListManagementOptions` creates contacts a person would want to check.
- **Naming and paths:** the page is "Sending" at `/ses/sent`, though it shows the account and
  the suppression list, and nothing sent. The breadcrumb is only "SES".

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation | TypeScript (`"<Op>Command" "client-sesv2"`) | Python (`"sesv2" "<op>("`) |
| --- | --- | --- |
| SendEmail | 2,820 | 1,228 |
| GetEmailIdentity | 341 | |
| GetAccount | 308 | |
| CreateEmailIdentity | 245 | 225 |
| CreateConfigurationSetEventDestination | 178 | |
| DeleteEmailIdentity | 136 | |
| PutEmailIdentityMailFromAttributes | 127 | |
| CreateConfigurationSet | 119 | |
| SendBulkEmail | 103 | 50 |
| ListEmailIdentities | 88 | |
| CreateContactList | 80 | |
| CreateEmailTemplate | 69 | 87 |
| ListSuppressedDestinations | 56 | |
| UpdateEmailTemplate | 45 | |
| GetEmailTemplate | 44 | |
| PutSuppressedDestination | 41 | |
| DeleteEmailTemplate | 40 | |
| CreateContact | 35 | |
| ListEmailTemplates | 33 | |
| TestRenderEmailTemplate | 23 | |

Counts are GitHub's estimates of files that name the command and the v2 client (or `sesv2`, in
Python), with forks, vendored code and tests. `SendEmail` and `send_email` are also SES v1's
names; the second term keeps most v1 code out, not all. Setup operations (identities,
configuration sets) are inflated by infrastructure scripts and tests.

- **AWS's SDK code examples** (code library): basics "Verify an email identity and send
  messages" (CreateEmailIdentity, GetEmailIdentity, SendEmail, DeleteEmailIdentity, going by
  its name); actions for identities, templates, contact lists, contacts, configuration sets,
  tenants and SendBulkEmail; and a **newsletter scenario**: create an identity, a contact list
  and a template; add three contacts and send each a welcome email; list the contacts and send
  each the newsletter with `SendEmail` and the template, with `ListManagementOptions`; then
  delete the contact list, the template and, optionally, the identity.
  [sesv2 examples](https://docs.aws.amazon.com/code-library/latest/ug/sesv2_code_examples.html),
  [newsletter](https://docs.aws.amazon.com/code-library/latest/ug/sesv2_example_sesv2_NewsletterWorkflow_section.md)
- **The developer guide** sends personalized mail by creating a template, then `SendEmail` with
  `Template` (one destination) or `SendBulkEmail` (up to 50), and recommends a configuration
  set publishing Rendering Failure events to SNS to catch bad template data.
  [send-personalized-email-api](https://docs.aws.amazon.com/ses/latest/DeveloperGuide/send-personalized-email-api.html)
- **The CDK:** `EmailIdentity` (`AWS::SES::EmailIdentity`); with
  `Identity.publicHostedZone(zone)` it also creates the Easy DKIM CNAMEs, and the MX and TXT
  records of a custom MAIL FROM domain, in Route 53, so on the emulator a deployed domain
  should verify on its own; with `Identity.domain` the records are the person's to add.
  `ConfigurationSet` (TLS policy, dedicated IP pool, suppression reasons, VDM options) with
  `addEventDestination` (SNS, CloudWatch, Firehose, or EventBridge's default bus);
  `DedicatedIpPool`; `VdmAttributes`; receiving (`ReceiptRuleSet`, `ReceiptRule`,
  `ReceiptFilter`, `dropSpam`), which is SES v1. No L2 for templates or contact lists.
  [aws_ses](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ses-readme.html)

Tiers:

- **Core:** SendEmail; CreateEmailIdentity, GetEmailIdentity, ListEmailIdentities,
  DeleteEmailIdentity; GetAccount. The top of every count and the basics example.
- **Common:** email templates (Create, Get, List, Update, Delete, TestRender) and sending with
  one (SendEmail with `Template`, SendBulkEmail); configuration sets and their event
  destinations (what the CDK creates, and how events reach other services); an identity's
  settings (MAIL FROM, DKIM signing, feedback forwarding, default configuration set, policies);
  the suppression list (Put, List, Get, Delete) and the account's switches (production access,
  sending, suppression reasons); contact lists and contacts (the newsletter scenario);
  GetMessageInsights (no count, but the one way to read back a sent message); tags.
- **Rare or production-only:** dedicated IPs and pools, VDM, reputation entities, tenants,
  multi-region endpoints, import and export jobs (bulk suppression and contacts from S3),
  recommendations, custom verification email templates (no email is delivered locally),
  S/MIME certificates, pricing and delivery attributes, blacklist reports,
  BatchGetMetricData and GetEmailAddressInsights: they describe deliverability, which a local
  instance doesn't have. The deliverability operations are also not implemented.

### Use cases

For a person running the emulator locally, most frequent first:

1. Make their code's send work: create (or check) the sender's identity and get it verified,
   and leave the sandbox, so `SendEmail` stops failing with `MessageRejected`.
2. See what their code sent: find a message by ID or recipient, its from, to, subject, tags,
   configuration set and what happened to it; check the account's send count went up.
3. Send a test email to trigger a flow: from an identity, through a configuration set, to a
   normal address or a simulator address (bounce, complaint), then watch the event arrive in
   SNS, an SQS queue, EventBridge or CloudWatch Logs, in their consoles.
4. Inspect what a stack created: identities (verification, DKIM records, MAIL FROM, default
   configuration set), configuration sets and where their event destinations publish.
5. Seed or check templates: create or edit a template, render it with sample data to see the
   subject, text and HTML, send with it; check what their code created.
6. Exercise suppression: add an address to the suppression list to test their bounce
   handling, remove one, change the reasons.
7. Check list management: a contact list's topics, its contacts and their preferences after
   their code subscribed or unsubscribed someone.
8. Reset state: delete identities, templates, configuration sets, suppressed addresses and
   contacts.

### How AWS presents it

Researched 2026-12-18 from the SES developer guide; items marked (unverified) come from general
knowledge of the console, not from a page read.

- **Navigation:** Account dashboard, Reputation metrics, SMTP settings; under Configuration:
  Verified identities, Configuration sets, Suppression list. Also Email templates, Dedicated
  IPs, Virtual Deliverability Manager, Mail Manager and Email receiving (unverified).
  [monitor-sending-activity-console](https://docs.aws.amazon.com/ses/latest/dg/monitor-sending-activity-console.html)
- **Account dashboard:** Sending limits (daily quota, maximum send rate); Account health
  (Healthy, Under review, Paused); Daily email usage (sent, remaining, percentage used); four
  sending statistics charts (sends, rejects, bounces, complaints) over 1 to 14 days, each with
  "View in CloudWatch". The sandbox and "Request production access" sit here too (unverified).
  [monitor-sending-activity-console](https://docs.aws.amazon.com/ses/latest/dg/monitor-sending-activity-console.html)
- **Verified identities:** one table of domains and addresses, with a Status column (Verified,
  Failure, Pending, Temporary Failure, Not started) to sort by; choosing one opens its page.
  Other columns (identity type, the identity's name) are unverified.
  [view-verified-domains](https://docs.aws.amazon.com/ses/latest/dg/view-verified-domains.html)
- **An identity's page:** an Authentication tab with two containers, DomainKeys Identified
  Mail (DKIM) and Custom MAIL FROM domain, each with Edit, and "Publish DNS records to Route53"
  when the domain is in Route 53 and the records aren't there. Tabs for Notifications
  (feedback forwarding, SNS topics), Configuration set (the default), Authorization (policies)
  and Tags (unverified).
  [edit-verified-domain](https://docs.aws.amazon.com/ses/latest/dg/edit-verified-domain.html)
- **Send test email** (from an identity): Email format, Formatted (plain text in Body) or Raw
  (a whole RFC 5322 message, for HTML or attachments); a Scenario drop-down over the mailbox
  simulator (successful delivery, bounce, automatic response, complaint, suppression list) or
  Custom with a recipient, which in the sandbox must be verified. The simulator's addresses are
  `success@`, `bounce@`, `ooto@`, `complaint@` and `suppressionlist@simulator.amazonses.com`,
  with `+label` allowed. From, Subject and configuration set fields are unverified.
  [send-an-email-from-console](https://docs.aws.amazon.com/ses/latest/DeveloperGuide/send-an-email-from-console.html)
- **Configuration sets:** a table by Name; a set's page has an Event destinations tab with "Add
  destination": a three-step wizard (select event types: Sends, Rendering failures, Rejects,
  Deliveries, Hard bounces, Complaints, Delivery delays, Subscriptions, Opens, Clicks; specify
  the destination: CloudWatch, Firehose, EventBridge, Pinpoint or SNS, with a name and Enabled;
  review). Each destination has Edit, an Enable or Disable toggle and Delete.
  [event-destinations-manage](https://docs.aws.amazon.com/ses/latest/dg/event-destinations-manage.html)
- **Suppression list:** an Account-level settings pane (Enabled, reasons Bounce and Complaint,
  Edit); a table of addresses with reason and date added; Add email address (several at once,
  each with a reason), Remove (selected rows, or typed addresses), a report of the bounce or
  complaint that put an address there; Bulk actions from a CSV or JSON file, run as import
  jobs. Sending to a suppressed address is accepted and not delivered, and still counts against
  the quota.
  [sending-email-suppression-list](https://docs.aws.amazon.com/ses/latest/DeveloperGuide/sending-email-suppression-list.html)
- **Contact lists:** the guide manages them through the API and CLI only, and mentions the
  console only for bulk imports. One contact list per account, up to 20 topics, each topic
  `OPT_IN` or `OPT_OUT` by default; a send with `ListManagementOptions` adds an unknown
  recipient as a contact, bounces mail to unsubscribed contacts, and fills
  `{{amazonSESUnsubscribeUrl}}`.
  [sending-email-list-management](https://docs.aws.amazon.com/ses/latest/dg/sending-email-list-management.html)
- **Templates:** the guide covers them through the API and CLI (`{{name}}` placeholders in
  Subject, Text and Html; 20,000 per Region, 500 KB each). A console page for them is
  unverified.
  [send-personalized-email-api](https://docs.aws.amazon.com/ses/latest/DeveloperGuide/send-personalized-email-api.html)

AWS's console has no list of sent messages either (unverified); the nearest is the dashboard's
counts and, per message, Virtual Deliverability Manager's message insights (unverified).

### How others present it

- **Google Cloud:** no email-sending service of its own; its Compute Engine docs send mail
  through third parties (SendGrid, Mailgun, Mailjet). Nothing to take.
  [sending-mail](https://docs.cloud.google.com/compute/docs/sending-mail?authuser=0)
- **Azure Communication Services Email:** "Try Email" in the portal sends from a verified
  domain (sender domain, recipient, subject, body), shows the send going from queued to sent,
  then offers a code snippet in a chosen language for the same call. A custom domain's
  Configure panel lists each record to add (TXT for verification and SPF, two DKIM CNAMEs)
  with its type, name and value, and the domains list shows the status. Worth taking: the
  snippet of the call just made; every record to add, with its status, in one table.
  [send-email](https://learn.microsoft.com/en-us/azure/communication-services/quickstarts/email/send-email),
  [add-custom-verified-domains](https://learn.microsoft.com/en-gb/azure/communication-services/quickstarts/email/add-custom-verified-domains)
- **LocalStack:** keeps every sent message and serves them at `/_aws/ses` (filtered by message
  ID or sender; `DELETE` clears them), and saves each as JSON in its state folder. Its resource
  browser creates identities, lists the sent emails per identity with their details, and sends
  new ones (To, CC, BCC, text or HTML). Identities verify on their own. Worth taking: sent mail
  listed per identity, with a detail page. AWS Emulator UI can only do this through operations the
  model has (ontology rule 5: the app reads no emulator files).
  [ses](https://docs.localstack.cloud/aws/services/ses/)
- **aws-ses-v2-local** (a stand-in SES server for tests): a built-in web viewer with a live
  inbox that renders HTML, and `GET /store` for tests to read sent mail; it handles SendEmail
  (Simple, Raw, Template), SendBulkEmail, the template operations, TestRender and GetAccount.
  Worth taking: the inbox as the main page, updating live.
  [aws-ses-v2-local](https://github.com/domdomegg/aws-ses-v2-local)
- **Mailpit** (an SMTP catcher for development): search; a message's formatted HTML,
  highlighted HTML source, text, headers, raw source and attachments with thumbnails; an HTML
  compatibility check, a link check, a spam score; real-time updates; a mobile or tablet
  preview. Worth taking: one message shown as HTML, text, headers and raw, in tabs.
  [mailpit](https://github.com/axllent/mailpit)

Not confirmed from docs: LocalStack's resource browser's columns, aws-ses-v2-local's message
page, and whether the AWS console's test send offers a configuration set.

Ideas ranked for a person running the emulator locally:

1. **A list of sent messages.** SES has no operation that lists them, so the console keeps
   the message IDs it sent itself (per instance, for the session), takes a pasted ID from the
   person's logs, and reads each with `GetMessageInsights` (from, subject, tags, per-recipient
   events), if the probe shows the emulator answers it. A second route, for mail the person's
   code sent: a configuration set whose event destination publishes to SNS or EventBridge,
   whose events carry each message's headers and recipients; the console could show them by
   reading the queue or log group they land in (LocalStack, aws-ses-v2-local). Both depend on
   the probe; the second also creates things on the instance, so it would ask first.
2. **A better test send, from anywhere in the console:** Formatted, Raw or Template; CC, BCC,
   Reply-To; a configuration set; email tags; a scenario picker for the mailbox simulator
   (AWS); afterwards the message ID with a link to its insights, and the call as `aws sesv2`
   CLI or SDK code to copy (Azure's snippet).
3. **Templates:** list, edit Subject, Text and HTML, render with sample JSON through
   `TestRenderEmailTemplate` and show the result as text and HTML (Mailpit's tabs), send with
   one. Better than AWS's console, which leaves templates to the API. HTML from a template
   is untrusted: the app's CSP and a sandboxed frame decide how it can be shown (a security
   question for the plan).
4. **Configuration sets with their event destinations:** where each publishes (topic, bus,
   log group, stream) with links to that service's console, its event types, enable or
   disable, add one (AWS's wizard, in one form). This is how a person watches a flow.
5. **An identity's page that edits:** MAIL FROM, DKIM signing, feedback forwarding, default
   configuration set, policies, tags; "Publish to Route 53" for MAIL FROM's MX and TXT too
   (AWS). Every record to add in one table with its status (Azure).
6. **An account page:** limits, usage, health and sandbox (AWS's dashboard), with the switches
   that change what a send does: sending on or off, suppression reasons; production access
   asked for without the fixed placeholder text being a surprise.
7. **The suppression list:** add several addresses at once, remove several, filter (AWS).
8. **Contact lists:** topics with their defaults, contacts with per-topic status and
   attributes (better than AWS's console, which has none).

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **Account:** sandbox on a fresh instance (200 a day, 1 a second); production access granted
  at once; an unverified sender refused (`MessageRejected`); account-wide sending off refuses
  sends (`SendingPausedException`).
- **Identities:** an address verifies by itself after a few seconds; a domain verifies once its
  DKIM CNAMEs are in a Route 53 zone. Identity settings and tags read back.
- **Sending:** Simple works; Raw with the sender only in the MIME header is not implemented.
  `GetMessageInsights` and `BatchGetMetricData` answer "enable Virtual Deliverability Manager":
  the console can't read back what was sent.
- **Templates work:** create, get, list, update, TestRenderEmailTemplate (a missing variable is a
  `BadRequestException`), send with one, bulk send (one result per entry).
- **Configuration sets:** create, event destinations (read back whole), options; a paused set
  refuses sends. An SNS event destination delivered nothing to the subscribed queue in this
  run, so events can't be watched yet.
- **Suppression list** put, get, list, delete; the simulator's bounce address landed on it.
  Contact lists and topics round-trip.

What the probe should look for, from the model and AWS's docs:

- **Sending in the sandbox:** `SendEmail` from an unverified sender, and to an unverified
  recipient, fails with `MessageRejected` (AWS); after `PutAccountDetails` with
  `ProductionAccessEnabled`, how soon `GetAccount` reports it granted (the console says
  "within a second").
- **Verification:** an address goes from `PENDING` to `SUCCESS` on its own, with nothing sent
  (the console says so); a domain verifies once its DKIM CNAMEs are in a Route 53 hosted zone
  on the instance; `VerificationInfo` (last checked, error type) before and after. Whether a
  MAIL FROM domain's status follows its MX and TXT records the same way.
- **What a send leaves behind:** `SentLast24Hours` counting each send (and the `-0` of a
  fresh account the console works around); `GetMessageInsights` for a sent ID: does it return
  the from, subject, tags and per-recipient events, or `NotFoundException`? This decides idea 1.
- **Raw and template sends:** a Raw MIME message with an attachment is accepted; templates
  read back as written, render through `TestRenderEmailTemplate` with the data replaced (and
  what a missing variable does); `SendEmail` with an unknown template fails with
  `NotFoundException`; `SendBulkEmail` returns one result per entry with its own message ID.
- **Event destinations:** whether events are published at all. Send through a configuration
  set with an SNS destination subscribed by an SQS queue, then read the queue: Send and
  Delivery events for a plain send; Bounce and Complaint for the simulator's addresses; a
  RenderingFailure for bad template data. If nothing arrives, the "watch a flow" use case
  stops at the send, and the console should say so.
- **Suppression:** a suppressed address is accepted and not delivered (AWS), the count still
  rises; the simulator's bounces aren't added to the list (AWS); the account's reasons change
  with `PutAccountSuppressionAttributes`; a configuration set's own reasons.
- **Switches:** sending off on the account (`SendingPausedException` on AWS) and on a
  configuration set (`ConfigurationSetSendingPausedException`).
- **Contact lists:** a second contact list refused (AWS allows one); contacts with topic
  preferences and `UnsubscribeAll` read back; a send with `ListManagementOptions` adding an
  unknown recipient as a contact; `ListContacts` filtered by topic and status.
- **Identity settings and tags:** each `PutEmailIdentity…` setting reads back in
  `GetEmailIdentity`; a policy reads back; tags given at create show in `ListTagsForResource`
  by the identity's ARN.
- **Pagination:** `ListEmailTemplates` with `PageSize` 2 returns a `NextToken`.
- **Metrics:** `BatchGetMetricData` for `SEND` over the last hour: a count, or nothing.
- **Deletes:** each delete, and `NotFoundException` afterwards.

The probe script, to run (then run again on a new release):

```sh
#!/usr/bin/env bash
# Probes SES (v2) on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-sesv2.sh
set -uo pipefail

sender=probe@example.com
domain=probe.example.com
to=someone@example.org
tmp="$(mktemp -d)"
ses() { aws sesv2 "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }

step "GetAccount on a fresh instance: sandbox, quota, SentLast24Hours (-0 seen before)"
ses get-account

step "SendEmail in the sandbox from an unverified sender (AWS: MessageRejected)"
ses send-email --from-email-address "$sender" --destination "ToAddresses=$to" \
  --content 'Simple={Subject={Data=Hi},Body={Text={Data=hello}}}'

step "CreateEmailIdentity: an address, with tags; then a domain (DKIM tokens)"
ses create-email-identity --email-identity "$sender" --tags Key=env,Value=probe
ses create-email-identity --email-identity "$domain"
ses list-email-identities
check "an address goes PENDING to SUCCESS on its own after a few seconds (no email sent)"
sleep 6
ses get-email-identity --email-identity "$sender" \
  --query '{Status:VerificationStatus,ForSending:VerifiedForSendingStatus,Info:VerificationInfo}'

step "The domain verifies once its DKIM CNAMEs are in a Route 53 hosted zone"
tokens="$(aws sesv2 get-email-identity --email-identity "$domain" --output json |
  jq -r '.DkimAttributes.Tokens[]')"
zone="$(aws route53 create-hosted-zone --name "$domain" --caller-reference "probe-$$" \
  --output json | jq -r '.HostedZone.Id')"
changes="$(for t in $tokens; do
  printf '{"Action":"UPSERT","ResourceRecordSet":{"Name":"%s._domainkey.%s",' "$t" "$domain"
  printf '"Type":"CNAME","TTL":300,"ResourceRecords":[{"Value":"%s.dkim.amazonses.com"}]}},' "$t"
done)"
aws route53 change-resource-record-sets --hosted-zone-id "$zone" \
  --change-batch "{\"Changes\":[${changes%,}]}" --output json | jq -c '.ChangeInfo.Status'
sleep 8
ses get-email-identity --email-identity "$domain" \
  --query '{Status:VerificationStatus,Dkim:DkimAttributes.Status,Info:VerificationInfo}'
check "the domain reaches SUCCESS; DkimAttributes.Status SUCCESS too"

step "Identity settings: MAIL FROM, feedback forwarding, DKIM on and off, policy, tags"
ses put-email-identity-mail-from-attributes --email-identity "$domain" \
  --mail-from-domain "mail.$domain" --behavior-on-mx-failure USE_DEFAULT_VALUE
ses put-email-identity-feedback-attributes --email-identity "$domain" --no-email-forwarding-enabled
ses put-email-identity-dkim-attributes --email-identity "$domain" --no-signing-enabled
ses create-email-identity-policy --email-identity "$domain" --policy-name probe \
  --policy '{"Version":"2012-10-17","Statement":[{"Effect":"Allow",
    "Principal":{"AWS":"111122223333"},"Action":"ses:SendEmail","Resource":"*"}]}'
ses get-email-identity-policies --email-identity "$domain"
account="$(aws sts get-caller-identity --query Account --output text)"
region="$(aws configure get region)"
arn="arn:aws:ses:$region:$account:identity/$sender"
ses list-tags-for-resource --resource-arn "$arn"
ses get-email-identity --email-identity "$domain" --query '{Mail:MailFromAttributes,
  Fwd:FeedbackForwardingStatus,Dkim:DkimAttributes.SigningEnabled,Policies:Policies}'
check "MAIL FROM status (PENDING until MX and TXT exist?), each setting reads back"
check "the identity's tags from CreateEmailIdentity read back by ARN"

step "Leave the sandbox: PutAccountDetails, then GetAccount"
ses put-account-details --mail-type TRANSACTIONAL --website-url https://example.com \
  --use-case-description probe --production-access-enabled
sleep 2
ses get-account --query '{Prod:ProductionAccessEnabled,Review:Details.ReviewDetails}'

step "SendEmail (Simple) and the count; then GetMessageInsights by its ID"
id="$(aws sesv2 send-email --from-email-address "$sender" --destination "ToAddresses=$to" \
  --content 'Simple={Subject={Data=Hello},Body={Text={Data=hello},Html={Data=<b>hello</b>}}}' \
  --email-tags Name=flow,Value=probe --output json | jq -r .MessageId)"
echo "message $id"
ses get-account --query 'SendQuota'
ses get-message-insights --message-id "$id"
check "GetMessageInsights: from, subject, tags, an Insights entry per destination with events"

step "SendEmail (Raw): a MIME message with an attachment"
{
  printf 'From: %s\nTo: %s\nSubject: Raw\nMIME-Version: 1.0\n' "$sender" "$to"
  printf 'Content-Type: multipart/mixed; boundary=b\n\n--b\nContent-Type: text/plain\n\nbody\n'
  printf -- '--b\nContent-Type: text/plain; name=a.txt\n'
  printf 'Content-Disposition: attachment\n\nfile\n--b--\n'
} >"$tmp/raw.eml"
ses send-email --content "Raw={Data=$(base64 -w0 "$tmp/raw.eml")}"

step "Templates: create, get, list, update, test render, send with one, bulk send"
ses create-email-template --template-name welcome --template-content \
  'Subject="Hi {{name}}",Text="Dear {{name}}, code {{code}}",Html="<p>Dear {{name}}</p>"'
ses get-email-template --template-name welcome
ses list-email-templates
ses update-email-template --template-name welcome --template-content \
  'Subject="Hello {{name}}",Text="Dear {{name}}, code {{code}}",Html="<p>Hello {{name}}</p>"'
ses test-render-email-template --template-name welcome --template-data '{"name":"Ana","code":"42"}'
check "the rendered MIME has the replaced subject and both parts"
ses test-render-email-template --template-name welcome --template-data '{"name":"Ana"}'
check "a missing variable: rendered empty or an error (unverified on AWS); note which"
ses send-email --from-email-address "$sender" --destination "ToAddresses=$to" \
  --content '{"Template":{"TemplateName":"welcome",
    "TemplateData":"{\"name\":\"Ana\",\"code\":\"1\"}"}}'
ses send-email --from-email-address "$sender" --destination "ToAddresses=$to" \
  --content '{"Template":{"TemplateName":"nope","TemplateData":"{}"}}'
check "an unknown template: NotFoundException at send"
cat >"$tmp/bulk.json" <<'JSON'
{"DefaultContent": {"Template": {"TemplateName": "welcome",
  "TemplateData": "{\"name\":\"you\",\"code\":\"0\"}"}},
 "BulkEmailEntries": [
  {"Destination": {"ToAddresses": ["a@example.org"]}, "ReplacementEmailContent":
    {"ReplacementTemplate": {"ReplacementTemplateData": "{\"name\":\"A\"}"}}},
  {"Destination": {"ToAddresses": ["b@example.org"]}}]}
JSON
ses send-bulk-email --from-email-address "$sender" --cli-input-json "file://$tmp/bulk.json"
check "one result per entry, each with Status SUCCESS and its own MessageId"

step "Configuration set with an SNS event destination, delivered to an SQS queue"
topic="$(aws sns create-topic --name ses-events --output json | jq -r .TopicArn)"
queue="$(aws sqs create-queue --queue-name ses-events --output json | jq -r .QueueUrl)"
qarn="$(aws sqs get-queue-attributes --queue-url "$queue" --attribute-names QueueArn \
  --output json | jq -r .Attributes.QueueArn)"
aws sns subscribe --topic-arn "$topic" --protocol sqs --notification-endpoint "$qarn" \
  --attributes RawMessageDelivery=true --output json | jq -c .
ses create-configuration-set --configuration-set-name probe-set \
  --sending-options SendingEnabled=true --suppression-options SuppressedReasons=BOUNCE
ses list-configuration-sets
ses get-configuration-set --configuration-set-name probe-set
ses create-configuration-set-event-destination --configuration-set-name probe-set \
  --event-destination-name to-sns --event-destination \
  "{\"Enabled\":true,\"SnsDestination\":{\"TopicArn\":\"$topic\"},\"MatchingEventTypes\":
    [\"SEND\",\"DELIVERY\",\"BOUNCE\",\"COMPLAINT\",\"REJECT\",\"RENDERING_FAILURE\"]}"
ses get-configuration-set-event-destinations --configuration-set-name probe-set

step "Send through the set: a plain send, then the mailbox simulator's addresses"
for rcpt in "$to" success@simulator.amazonses.com bounce@simulator.amazonses.com \
  complaint@simulator.amazonses.com suppressionlist@simulator.amazonses.com; do
  ses send-email --from-email-address "$sender" --destination "ToAddresses=$rcpt" \
    --configuration-set-name probe-set \
    --content 'Simple={Subject={Data=Sim},Body={Text={Data=sim}}}' --query MessageId
done
ses send-email --from-email-address "$sender" --destination "ToAddresses=$to" \
  --configuration-set-name probe-set \
  --content '{"Template":{"TemplateName":"welcome","TemplateData":"not json"}}'
sleep 5
aws sqs receive-message --queue-url "$queue" --max-number-of-messages 10 --wait-time-seconds 5 \
  --output json | jq -c '.Messages[]?.Body | fromjson? | {eventType, to: .mail.destination}'
check "events reach SNS and the queue: Send, Delivery; Bounce, Complaint for the simulator"
check "a template with bad data: RenderingFailure event, or a send error"
ses list-suppressed-destinations
check "AWS doesn't add simulator bounces to the suppression list"

step "Configuration set: update the destination, put options, identity default set"
ses update-configuration-set-event-destination --configuration-set-name probe-set \
  --event-destination-name to-sns --event-destination \
  "{\"Enabled\":false,\"MatchingEventTypes\":[\"SEND\"],
    \"SnsDestination\":{\"TopicArn\":\"$topic\"}}"
ses put-configuration-set-sending-options --configuration-set-name probe-set --no-sending-enabled
ses send-email --from-email-address "$sender" --destination "ToAddresses=$to" \
  --configuration-set-name probe-set --content 'Simple={Subject={Data=Off},Body={Text={Data=off}}}'
check "sending disabled on the set: AWS rejects the send (ConfigurationSetSendingPausedException)"
ses put-email-identity-configuration-set-attributes --email-identity "$sender" \
  --configuration-set-name probe-set
ses get-email-identity --email-identity "$sender" --query ConfigurationSetName

step "Suppression list: put, get, list, send to a suppressed address, delete"
ses put-suppressed-destination --email-address gone@example.org --reason BOUNCE
ses get-suppressed-destination --email-address gone@example.org
ses list-suppressed-destinations
ses send-email --from-email-address "$sender" --destination "ToAddresses=gone@example.org" \
  --content 'Simple={Subject={Data=S},Body={Text={Data=s}}}'
check "AWS accepts the send and doesn't deliver it; count still goes up"
ses delete-suppressed-destination --email-address gone@example.org
ses put-account-suppression-attributes --suppressed-reasons COMPLAINT
ses get-account --query SuppressionAttributes

step "Contact list with topics, contacts, list management on send"
ses create-contact-list --contact-list-name news --topics \
  'TopicName=weekly,DisplayName=Weekly,DefaultSubscriptionStatus=OPT_IN' \
  'TopicName=offers,DisplayName=Offers,DefaultSubscriptionStatus=OPT_OUT'
ses create-contact-list --contact-list-name second
check "AWS allows one contact list per account: the second should fail"
ses create-contact --contact-list-name news --email-address ana@example.org \
  --topic-preferences TopicName=offers,SubscriptionStatus=OPT_IN --attributes-data '{"name":"Ana"}'
ses update-contact --contact-list-name news --email-address ana@example.org --unsubscribe-all
ses get-contact --contact-list-name news --email-address ana@example.org
ses send-email --from-email-address "$sender" --destination "ToAddresses=new@example.org" \
  --list-management-options ContactListName=news,TopicName=weekly \
  --content 'Simple={Subject={Data=N},Body={Text={Data=unsub {{amazonSESUnsubscribeUrl}}}}}'
ses list-contacts --contact-list-name news
check "a send with list management adds an unknown recipient as a contact (AWS does)"
ses list-contacts --contact-list-name news \
  --filter 'FilteredStatus=OPT_IN,TopicFilter={TopicName=weekly}'

step "Account switches: sending off, then a send (AWS: SendingPausedException)"
ses put-account-sending-attributes --no-sending-enabled
ses send-email --from-email-address "$sender" --destination "ToAddresses=$to" \
  --content 'Simple={Subject={Data=P},Body={Text={Data=p}}}'
ses put-account-sending-attributes --sending-enabled

step "Pagination: 5 templates, PageSize 2"
for i in 1 2 3 4 5; do
  ses create-email-template --template-name "t$i" \
    --template-content "Subject=s$i,Text=t$i" >/dev/null
done
aws sesv2 list-email-templates --page-size 2 --no-paginate --output json |
  jq '{names:[.TemplatesMetadata[].TemplateName],NextToken}'
check "a NextToken with PageSize 2 of 6"

step "BatchGetMetricData: SEND over the last hour"
now="$(date -u +%s)"
ses batch-get-metric-data --queries \
  "Id=q1,Namespace=VDM,Metric=SEND,StartDate=$((now - 3600)),EndDate=$now"
check "a SEND count that matches what was sent, or an empty result"

step "Clean up: delete everything, and the delete errors on what's gone"
ses delete-contact-list --contact-list-name news
ses delete-configuration-set-event-destination --configuration-set-name probe-set \
  --event-destination-name to-sns
ses delete-configuration-set --configuration-set-name probe-set
for t in welcome t1 t2 t3 t4 t5; do ses delete-email-template --template-name "$t"; done
ses delete-email-identity-policy --email-identity "$domain" --policy-name probe
ses delete-email-identity --email-identity "$domain"
ses delete-email-identity --email-identity "$sender"
ses get-email-identity --email-identity "$sender"
check "NotFoundException after the delete"
ses list-email-identities
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** ListEmailIdentities, GetEmailIdentity, CreateEmailIdentity, DeleteEmailIdentity,
  SendEmail, GetAccount (as now).
- **Common:** ListEmailTemplates, GetEmailTemplate, CreateEmailTemplate, UpdateEmailTemplate,
  DeleteEmailTemplate, TestRenderEmailTemplate (Templates); ListConfigurationSets,
  GetConfigurationSet, GetConfigurationSetEventDestinations, CreateConfigurationSet,
  DeleteConfigurationSet, PutConfigurationSetSendingOptions,
  CreateConfigurationSetEventDestination (Configuration sets); SendEmail with CC, BCC, a set and
  a template.
- **Left out:** a list of sent messages (GetMessageInsights needs VDM here; the probe), watching
  events through a destination (none arrived), Raw sends (not implemented as tried), contact
  lists, dedicated IPs, metrics. All stay in the generic console.

### Workflows

- Send a test from an identity: Simple or a template with data, to, CC, BCC, a configuration
  set, the mailbox simulator's outcomes in one click; send again.
- Write a template: subject, text, HTML with `{{variables}}`; render it with sample data made from
  its variables; see the rendered message as source (the app doesn't run its HTML).
- Configuration sets: pause or resume one (sends through it are refused), see where its events
  go (an SNS topic links to its page), add an SNS destination, create and delete.

### Layouts

A. **Two more sibling pages (recommended).** `/ses/templates` (Templates) and
   `/ses/configuration-sets` (Configuration sets) beside Identities and Sending; the send dialog
   grows. Resembles the current pages.

B. **Tabs on Sending** (Account, Suppression, Templates, Configuration sets). One page for
   everything not tied to an identity, but long, and templates want room to edit and render.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). A template's HTML is shown as source,
never rendered, which keeps the app's CSP question closed. No new term; `@aws-sdk/client-sesv2`
was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/ses/ses-data.ts`: the mailbox simulator's addresses, address lists, template data
  checks, a template's variables and sample data, a rendered message's headers and body.
- `api/ses`: SendEmail with CC, BCC, a configuration set and a template; templates (list, get,
  create or update, delete, render); configuration sets with their sending switch and event
  destinations (SNS, EventBridge, CloudWatch, Firehose, Pinpoint), pause, create, delete, add an
  SNS destination.
- `templates-page.tsx`: a template list, one template's parts and variables, Render with data,
  Create and Edit. `configuration-sets-page.tsx`: each set with a sending switch and its
  destinations (an SNS topic links to its page), Add SNS destination, create, delete.
  `send-email-dialog.tsx`: Simple or Template, CC, BCC, configuration set, simulator buttons, the
  message kept to send again.
- Tests: `test/ses-data.test.ts`. Smoke: create and render a template, pause a set, send Simple
  then from the template, and see 2 of 200.

Left for the next iteration:

- Editing an identity's settings (MAIL FROM, default set, feedback); several suppressed
  addresses at once; contact lists.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
