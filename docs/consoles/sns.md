# SNS console (`sns`)

Status: done (iteration 2)
Release: 1.0.1325 (researched and probed on 1.0.1296) · Category: Application Integration ·
Custom console: Topics (`/sns/topics`: name, type, display name, subscription counts, ARN;
create, delete), a topic's page (`/sns/topics/$topic`: settings, subscriptions with their filter
policy, raw delivery and dead-letter queue, edit, subscribe, unsubscribe, publish and where it
went, access policy, tags) and Subscriptions (`/sns/subscriptions`: every topic's subscriptions)

## Research

### Model

42 operations, all 42 implemented (AWS query protocol, API 2010-03-31). The model binds no
model resources; topics and subscriptions are addressed by ARN, and a topic is found by name only
by listing (`ListTopics`). Nothing a console wants is not implemented. "Implemented" says only
that the release has code for an operation: whether it delivers messages as AWS does is the
probe's question.

The nouns that matter for a console:

- Topic: `CreateTopic` (`Name`, `Attributes`, `Tags`; idempotent for the same name and
  attributes), `ListTopics` (paginated, ARNs only), `DeleteTopic` (its subscriptions go with it).
- TopicAttribute: `GetTopicAttributes`, `SetTopicAttributes` (one attribute per call).
  Everything about a topic is an attribute, as strings: `DisplayName`, `Owner`, `Policy` (JSON
  text), `DeliveryPolicy` and `EffectiveDeliveryPolicy` (HTTP/S retries, JSON text),
  `SubscriptionsConfirmed`, `SubscriptionsPending`, `SubscriptionsDeleted`, `TracingConfig`
  (`PassThrough` or `Active`), `SignatureVersion`, `KmsMasterKeyId`, `MaximumMessageSize` (only
  returned when set; 256 KiB by default, up to 1 MiB), delivery status logging per protocol
  (`<Protocol>SuccessFeedbackRoleArn`, `…SuccessFeedbackSampleRate`, `…FailureFeedbackRoleArn`
  for HTTP, Firehose, Lambda, application and SQS), and for FIFO topics `FifoTopic`,
  `ContentBasedDeduplication`, `FifoThroughputScope`, `ArchivePolicy` and
  `BeginningArchiveTime`.
- Subscription: `Subscribe` (`Protocol`, `Endpoint`, `Attributes`, `ReturnSubscriptionArn`),
  `ListSubscriptionsByTopic` and `ListSubscriptions` (both paginated; protocol, endpoint, owner,
  topic and ARN), `Unsubscribe`, `ConfirmSubscription` (a token sent to the endpoint). A
  subscription waiting for confirmation is listed with the ARN `PendingConfirmation`, so it
  can't be addressed until confirmed. Protocols: `sqs`, `lambda`, `http`, `https`, `email`,
  `email-json`, `sms`, `application`, `firehose`.
- SubscriptionAttribute: `GetSubscriptionAttributes`, `SetSubscriptionAttributes`:
  `FilterPolicy` (JSON text), `FilterPolicyScope` (`MessageAttributes`, the default, or
  `MessageBody`), `RawMessageDelivery`, `RedrivePolicy` (a dead-letter queue, as
  `{"deadLetterTargetArn": …}`), `DeliveryPolicy`, `SubscriptionRoleArn` (Firehose),
  `ReplayPolicy` (FIFO archives), and read-only `PendingConfirmation`,
  `ConfirmationWasAuthenticated`, `EffectiveDeliveryPolicy`, `Owner`, `Protocol`, `Endpoint`,
  `TopicArn`.
- Publishing: `Publish` (`Message`, `Subject`, `MessageStructure` `json` for a message per
  protocol, `MessageAttributes` typed `String`, `String.Array`, `Number` or `Binary`,
  `MessageGroupId`, `MessageDeduplicationId`; also `TargetArn` for a platform endpoint or
  `PhoneNumber` for SMS) and `PublishBatch` (up to 10 entries, per-entry `Successful` and
  `Failed`).
- Tags: `ListTagsForResource`, `TagResource`, `UntagResource`. Permission: `AddPermission`,
  `RemovePermission`, which edit the topic's `Policy` by label.
- Mobile push: PlatformApplication (create, list, delete, attributes), PlatformEndpoint
  (`CreatePlatformEndpoint`, `ListEndpointsByPlatformApplication`, endpoint attributes,
  `DeleteEndpoint`).
- SMS: `Get/SetSMSAttributes`, opt-outs (`CheckIfPhoneNumberIsOptedOut`,
  `ListPhoneNumbersOptedOut`, `OptInPhoneNumber`), `ListOriginationNumbers`, and the SMS
  sandbox (create, list, verify, delete phone numbers; `GetSMSSandboxAccountStatus`).
- DataProtectionPolicy: `Get/PutDataProtectionPolicy`, which AWS documents as "no longer
  available to new customers".

Resource types: `AWS::SNS::Topic`, `AWS::SNS::Subscription`, `AWS::SNS::TopicPolicy` and
`AWS::SNS::TopicInlinePolicy` are all created.

### Console before iteration 2

Two pages, from `src/frontend/src/features/sns/` and `src/frontend/src/api/sns/`:

- **Topics** (`/sns`): a table of name and ARN, from `ListTopics` (all pages); Create topic (a
  name, a FIFO switch that adds `.fifo`, and content-based deduplication for FIFO); Delete per
  row, confirmed ("Its subscriptions are deleted with it").
- **A topic** (`/sns/$topic`, by name: `ListTopics` to find the ARN, then
  `GetTopicAttributes`): the ARN; confirmed and pending subscription counts; a line saying
  standard or FIFO, its deduplication and display name; the subscriptions table
  (`ListSubscriptionsByTopic`: protocol, endpoint, Confirmed or Pending; an SQS endpoint opens
  its queue on the SQS console; Unsubscribe, confirmed, only for confirmed ones).
- **Subscribe** (a dialog): a protocol; for `sqs`, a queue picked from the instance's queues
  (FIFO queues hidden for a standard topic), "Let the topic send to the queue" (adds a
  statement to the queue's policy, as AWS's console does) and raw message delivery; for any
  other protocol, the endpoint typed as text.
- **Publish** (a dialog): a body, a subject, string message attributes, and for FIFO a message
  group and (without content-based deduplication) a deduplication ID; it shows the message ID
  and says "Subscribed queues have it now". Publishing refreshes the SQS console's queries.

What's missing or awkward, measured against the use cases below:

- **Seeing where a message went:** after Publish the person must open each queue on the SQS
  console; nothing says which subscriptions should have received it. The dialog's "Subscribed
  queues have it now" is wrong whenever a filter policy excludes the message or the queue's
  policy doesn't let the topic send.
- **Filter policies:** not shown, not settable at subscribe, not editable. They decide which
  subscriber gets what, and the CDK sets them (`filterPolicy`, `filterPolicyWithMessageBody`),
  so "why didn't my subscriber get it" can't be answered here.
- **Subscription settings:** raw delivery and the dead-letter queue (`RedrivePolicy`) aren't
  shown or editable; raw delivery is offered only for queues, though HTTP/S and Firehose take
  it too. There is no subscription detail (`GetSubscriptionAttributes`) at all.
- **Message attributes:** Publish sends only `String` attributes. `Number` (for numeric
  filters), `String.Array` and `Binary` can't be sent, and the body isn't checked or formatted
  as JSON. No `MessageStructure` (a message per protocol), no batch or repeat, and the dialog
  forgets the last message once closed, so re-publishing a test message means typing it again.
- **Topic list:** name and ARN only: no type, display name or subscription counts, no filter,
  no copy button, no picking several to delete. Delete asks in a dialog, where AWS asks to type
  `delete me`.
- **Topic settings:** only display name (read-only), FIFO and deduplication. No access policy
  (who may publish: EventBridge, S3, CloudWatch alarms), delivery policy, tracing, KMS key,
  maximum message size, archive policy, owner or tags, and nothing is editable. These are what
  a stack sets.
- **Create topic:** no display name, tags or attributes.
- **Endpoints:** only SQS endpoints link to their console; a Lambda endpoint could open its
  function on the Lambda console, and the Subscribe dialog takes a Lambda ARN as typed text
  rather than picking from the instance's functions.
- **Pending subscriptions:** shown, but they can't be confirmed (`ConfirmSubscription`) or
  removed, so an HTTP subscription to a local server stays stuck.
- **Across topics:** no list of every subscription (`ListSubscriptions`), so "which topics
  feed this queue or function" needs opening each topic.
- **Small things:** no copy buttons for topic or subscription ARNs.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | With the SNS client | Python (`<op>(`) |
| --- | --- | --- | --- |
| Publish | 12,864 | 3,536 | |
| Subscribe | 5,072 (other libraries' `SubscribeCommand`s too) | 511 | |
| CreateTopic | 712 | 493 | 24,448 (other libraries' `create_topic`s too) |
| Unsubscribe | 1,210 | 172 | |
| ListTopics | 358 | | |
| DeleteTopic | 326 | | |
| GetTopicAttributes | 276 | | |
| ListSubscriptionsByTopic | 268 | | 1,010 |
| SetTopicAttributes | 173 | | |
| PublishBatch | 162 | | 6,944 (other `publish_batch`es) |
| ListSubscriptions | 148 | | |
| GetSubscriptionAttributes | 127 | | |
| CreatePlatformEndpoint | 117 | | |
| SetSubscriptionAttributes | 114 | | 426 |
| ConfirmSubscription | 102 | | |
| TagResource | 6,848 (every service's client has one) | 61 | |
| ListTagsForResource | 5,000 (the same) | | |
| AddPermission | 414 (Lambda's and SQS's too) | | |

Counts are GitHub's estimates, with forks, vendored code and tests. "With the SNS client" counts
files that also name SNS's client package, which strips other libraries' commands of the same
name; it is the fairer comparison for `Subscribe`, `Unsubscribe` and `TagResource`.

- **AWS's SDK examples** (JavaScript v3, read from the code library page; the
  `awsdocs/aws-doc-sdk-examples` repository itself wasn't reachable from this session): actions
  for ListTopics (with `paginateListTopics`), CreateTopic, DeleteTopic, GetTopicAttributes,
  SetTopicAttributes (`DisplayName`), ListSubscriptionsByTopic, Subscribe (email, application,
  Lambda, SQS, and SQS with `FilterPolicyScope` `MessageAttributes` and a `FilterPolicy` of
  `{"event": ["order_placed"]}`), ConfirmSubscription (`AuthenticateOnUnsubscribe`),
  Unsubscribe, Publish, and SMS's GetSMSAttributes, SetSMSAttributes and
  CheckIfPhoneNumberIsOptedOut. The "topics and queues" scenario: CreateTopic (FIFO and
  content-based deduplication optional), SQS CreateQueue and GetQueueAttributes (`QueueArn`),
  SetQueueAttributes (a `Policy` letting the topic send, conditioned on `aws:SourceArn`),
  Subscribe (a filter policy on a `String.Array` attribute for FIFO), Publish in a loop (group,
  deduplication ID, a `String.Array` attribute), SQS ReceiveMessage and DeleteMessageBatch,
  then Unsubscribe, DeleteQueue and DeleteTopic.
  [javascript_3_sns_code_examples](https://docs.aws.amazon.com/en_en/code-library/latest/ug/javascript_3_sns_code_examples.html)
- **The CDK:** `sns.Topic` makes an `AWS::SNS::Topic` with `displayName`, `fifo` (adding
  `.fifo`), `contentBasedDeduplication`, `signatureVersion`, `tracingConfig`,
  `fifoThroughputScope`, `messageRetentionPeriodInDays` (the FIFO archive policy),
  `loggingConfigs` (delivery status logging) and `enforceSSL` (a policy statement).
  `addToResourcePolicy` and `TopicPolicy` make an `AWS::SNS::TopicPolicy`. Subscriptions come
  from `aws-sns-subscriptions`: `SqsSubscription`, `LambdaSubscription`, `UrlSubscription`
  (with a `deliveryPolicy`), `EmailSubscription`, `SmsSubscription`, `FirehoseSubscription`
  (with `rawMessageDelivery`); each takes a `filterPolicy` (attribute filters built from
  `SubscriptionFilter`: string allow and deny lists, prefixes, suffixes, numeric ranges,
  exists) or a `filterPolicyWithMessageBody`, and a `deadLetterQueue`. Subscribing an encrypted
  queue grants SNS the KMS key. Neither page mentions a custom resource.
  [aws_sns readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_sns-readme.html),
  [aws_sns_subscriptions readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_sns_subscriptions-readme.html).
  From general knowledge (unverified): `SqsSubscription` adds a statement to the queue's policy
  letting the topic send, and `LambdaSubscription` adds an `AWS::Lambda::Permission` for
  `sns.amazonaws.com`; `rawMessageDelivery` is a prop of `SqsSubscription` too. So a deployed
  stack leaves topics with filtered, raw or dead-lettered subscriptions to queues and
  functions, which is what a person then inspects and publishes to.

Tiers:

- **Core:** ListTopics, CreateTopic, DeleteTopic, GetTopicAttributes, Subscribe,
  ListSubscriptionsByTopic, Unsubscribe, Publish. The top of every count, every SDK example,
  and the topics-and-queues scenario.
- **Common:** GetSubscriptionAttributes and SetSubscriptionAttributes (filter policies, their
  scope, raw delivery, the dead-letter queue: what the CDK sets and what decides delivery);
  SetTopicAttributes (display name, policy, delivery policy, tracing; 173); PublishBatch (162);
  ListSubscriptions (148; what feeds a given queue or function); ConfirmSubscription (102; the
  only way to finish an HTTP/S subscription to a local server); tags (cheap to show).
- **Rare or production-only:** mobile push (platform applications and endpoints; 117 for
  CreatePlatformEndpoint, and nothing reaches a phone locally), SMS (attributes, opt-outs,
  origination numbers, the sandbox: account-level and billing-bound), data protection policies
  (closed to new customers), AddPermission and RemovePermission (a policy does the same, and
  the CDK writes policies), delivery status logging roles and sample rates, FIFO archive and
  replay, `FifoThroughputScope`, `MaximumMessageSize`. They stay reachable from the generic
  console.

### Use cases

For a person running the emulator locally, most frequent first:

1. Trigger a flow: publish a test message (usually JSON, with typed message attributes; a
   group and deduplication ID on FIFO) to a topic their code or a stack created, to wake the
   queues and functions behind it, then watch them in the SQS and Lambda consoles.
2. See where a message went: which subscriptions should have received it and which filtered
   it out, and for queues, whether it arrived (the SQS console shows the message).
3. Check what a stack created: the topics, their type, display name and settings (access
   policy, delivery policy, tracing, KMS key, tags), and each subscription's protocol,
   endpoint, filter policy and scope, raw delivery and dead-letter queue.
4. Debug a subscriber that got nothing: a filter policy that doesn't match the attributes or
   body, a queue policy that doesn't let the topic send, raw delivery on or off (the consumer
   parses SNS's envelope or not), a subscription still pending, a FIFO and standard mismatch.
5. Change a filter policy (or raw delivery, or the dead-letter queue) and publish again, until
   the right subscribers get the right messages.
6. Wire things by hand: subscribe a queue (letting the topic send), a function, or a local HTTP
   server, with a filter policy and raw delivery from the start.
7. Confirm a pending subscription to a local HTTP/S endpoint, or remove it.
8. Reset state: unsubscribe, delete topics (with their subscriptions), several at once.
9. See what feeds a queue or function across every topic (`ListSubscriptions`), and hand a
   topic ARN to other code (an environment variable, a config file).
10. Create a topic to test against, with a display name, FIFO settings, a policy and tags.

### How AWS presents it

Researched 2026-12-18 from the SNS developer guide; items marked (unverified) come from general
knowledge of the console, not from a page read. No page read lists the Topics or Subscriptions
list columns or the topic page's tabs.

- **Navigation:** Topics and Subscriptions in the left panel (read: several pages start there);
  Mobile, with Push notifications and Text messaging (SMS) (unverified).
- **Create topic:** Details: Type (Standard or FIFO; neither type nor name changes later),
  Name (`.fifo` for FIFO), Display name, content-based deduplication (FIFO); Maximum message
  size (up to 1,024 KiB); Encryption (the AWS managed key `alias/aws/sns` by default, or a
  chosen KMS key); Access policy (a default policy with `aws:SourceOwner`); Delivery retry
  policy (HTTP/S); Delivery status logging; Tags. Afterwards the topic's page shows Name, ARN,
  Display name and Topic owner in a Details section, and suggests copying the ARN.
  [sns-create-topic](https://docs.aws.amazon.com/sns/latest/dg/sns-create-topic.md)
- **A topic's page** (unverified as a set): the Details section, then tabs Subscriptions,
  Access policy, Data protection policy, Delivery policy (HTTP/S), Delivery status logging,
  Encryption, Tags, Integrations; actions Edit, Delete, Publish message. Edit holds the same
  sections as create; delivery status logging (protocol, success sample rate, IAM roles) is
  reached through Edit (read).
  [topics-attrib](https://docs.aws.amazon.com/sns/latest/dg/topics-attrib.html)
- **Publish message** (its own page, from a topic picked on the Topics list): Message details
  (Subject; Message group ID, required on FIFO and optional on standard, where it reaches only
  SQS standard queues; Message deduplication ID on FIFO, optional with content-based
  deduplication; TTL for mobile push); Message body ("Identical payload for all delivery
  protocols" or "Custom payload for each delivery protocol", which is `MessageStructure`
  `json`); Message attributes (Type `String`, `String.Array` or `Number`, Name, Value, with
  arrays written as JSON). After publishing it returns to the topic's page.
  [sns-publishing](https://docs.aws.amazon.com/sns/latest/dg/sns-publishing.html)
- **Create subscription** (from Subscriptions, or the topic's Subscriptions tab, unverified):
  Topic ARN, Protocol (HTTP/HTTPS, Email/Email-JSON, Firehose, Amazon SQS, AWS Lambda, Platform
  application endpoint, SMS), Endpoint (a queue ARN for SQS), Subscription role ARN
  (Firehose); then raw message delivery (Firehose, SQS, HTTP/S), Subscription filter policy,
  Filter policy scope, Redrive policy (dead-letter queue). Afterwards the subscription's own
  Details page opens. HTTP/S, email and other accounts' endpoints must confirm first.
  [sns-create-subscribe-endpoint-to-topic](https://docs.aws.amazon.com/sns/latest/dg/sns-create-subscribe-endpoint-to-topic.html)
- **Edit a subscription:** expand Subscription filter policy, choose attribute-based or
  payload-based filtering, type the policy in a JSON editor, Save changes; changes take up to
  15 minutes on AWS. Redrive policy: Enabled, then the queue's ARN; the dead-letter queue's
  policy must let the topic send.
  [message-filtering-apply](https://docs.aws.amazon.com/sns/latest/dg/message-filtering-apply.html),
  [sns-configure-dead-letter-queue](https://docs.aws.amazon.com/sns/latest/dg/sns-configure-dead-letter-queue.html)
- **Delete:** a topic, by typing `delete me`; its subscriptions are deleted asynchronously.
  A subscription, with one confirming click, and only when Confirmed: pending ones can't be
  deleted and expire after 48 hours. "Request confirmation" and "Confirm subscription" (paste
  the confirmation URL) on the Subscriptions page (unverified).
  [sns-delete-subscription-topic](https://docs.aws.amazon.com/sns/latest/dg/sns-delete-subscription-topic.html),
  [sns-email-notifications](https://docs.aws.amazon.com/sns/latest/dg/sns-email-notifications.html)
- **On a queue's page** in the SQS console: an SNS subscriptions tab and "Subscribe to Amazon
  SNS topic" (unverified; the SQS notes list the tab as unverified too).

### How others present it

- **Google Cloud Pub/Sub console:** creating a topic also creates a default subscription
  (`MyTopic-sub`), so a new topic can be published to and read at once; the topic's Messages
  tab has "Publish message"; a subscription's Messages tab has "Pull", with a warning that one
  pull may return nothing. Worth taking: a topic that comes with somewhere to see its messages
  (for AWS Emulator UI, offering to create and subscribe a queue in one step).
  [publish-receive-messages-console](https://docs.cloud.google.com/pubsub/docs/publish-receive-messages-console?hl=en)
- **Azure Service Bus topics (portal):** a subscription's page has a Filters section, where
  its rules live; rules are SQL filters (`user.Code LIKE 'order-%'`) or correlation filters on
  properties, and a new subscription has a `$Default` rule that takes everything. Actions on a
  rule can't be set in the portal. Worth taking: the filter belongs on the subscription's own
  page, front and centre.
  [service-bus-filter-examples](https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-filter-examples)
- **LocalStack:** developer endpoints under `/_aws/sns` keep what a local instance can't
  deliver: `platform-endpoint-messages` and `sms-messages` (list and clear), and
  `subscription-tokens/<subscription-arn>`, which returns a pending subscription's token to
  pass to `ConfirmSubscription`; it also delivers to HTTP endpoints that never confirmed. Its
  resource browser creates topics (name, attributes, tags), shows a topic's details and
  subscriptions, creates subscriptions (protocol, endpoint, attributes, delivery policy) and
  deletes topics. Worth taking as ideas only: the AWS Emulator has no such endpoints
  (unverified; the probe checks how a local HTTP subscription confirms).
  [localstack sns](https://docs.localstack.cloud/aws/services/sns/)
- **FakeSNS** (a Ruby fake): `GET /` returns all its state as YAML, `PUT /` replaces it,
  `DELETE /` resets it, and `POST /drain` delivers queued messages. Worth taking: the whole
  state at a glance, and a one-step reset.
  [fake_sns](https://www.rubydoc.info/gems/fake_sns/0.0.3)
- **local-sns** (a Java fake): no UI; subscriptions persist to `db.json`, and a File
  integration writes delivered messages to a file. Worth taking: nothing beyond the idea that
  "what was published" is worth keeping somewhere a person can read.
  [local-sns](https://github.com/jameskbride/local-sns)
- **AWS Toolkit for JetBrains:** right-click a queue, "Subscribe to SNS topic...", pick a topic
  from a list. Worth taking: subscribing from the queue's side, picking rather than typing.
  [sqs-sns](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/sqs-sns.html)

Not confirmed from docs: the columns of AWS's lists, AWS's topic tabs, the Pub/Sub topic page's
other tabs, the Azure portal's filter editor.

Ideas ranked for a person running the emulator locally:

1. Publish and see where it went: after publishing, list each subscription with what should
   have happened (filtered out, delivered, pending, no queue policy), and for queues, their
   message counts and a link to peek (new; AWS's console stops at the message ID). Whether
   AWS Emulator UI evaluates filter policies itself, or only observes queues, is a plan decision: the
   first would be the app deciding something the emulator does.
2. Subscriptions shown in full: filter policy (formatted JSON, its scope), raw delivery and
   dead-letter queue as columns or badges, each subscription's settings editable on a detail
   panel with a JSON editor for the filter (AWS's Edit, Azure's Filters section, the CDK's
   filters).
3. A publish form that matches AWS's and remembers: typed attributes (`String`, `Number`,
   `String.Array`, `Binary`), JSON body checked and formatted, a payload per protocol, FIFO
   group and deduplication ID (generated when empty), the last messages kept to publish again,
   and batch or repeat (AWS's Publish message page, PublishBatch).
4. A topic list with type, display name and subscription counts (confirmed and pending), a
   filter, copy ARN, and deleting several (AWS, Pub/Sub's list).
5. Topic settings readable and editable: access policy (who may publish), delivery policy,
   tracing, KMS key (linking to the KMS console), tags, archive policy, perhaps described as
   data like S3's settings (AWS's tabs and Edit).
6. Subscribe by picking endpoints from the instance: queues (as now), Lambda functions, with
   a filter policy, raw delivery and a dead-letter queue at creation; endpoints link to their
   consoles (AWS's create form, JetBrains' picker).
7. Pending subscriptions: say why they wait, confirm with a token when one is at hand, and
   remove them (LocalStack's tokens, AWS's Request confirmation).
8. Every subscription across topics on one page (AWS's Subscriptions page), answering "what
   feeds this queue"; the SQS and Lambda consoles could link to it.
9. A new topic with a queue already subscribed, to see its messages at once (Pub/Sub's default
   subscription).

### Probe

Run 2026-12-19 on 1.0.1296 (the script below; its HTTP listener was Python, which the dev shell
doesn't have, so it is Node now). Results:

- **Delivery to SQS** works, with SNS's envelope (`Type`, `MessageId` as Publish returned,
  `TopicArn`, `Subject`, `Message`, `Timestamp`, signature fields) or, with raw delivery, the bare
  body and the attributes as SQS message attributes.
- **Filter policies are applied**, on attributes (strings, numeric ranges) and on the body
  (`FilterPolicyScope` `MessageBody`); an invalid policy is refused with `InvalidParameter`.
- **A queue whose policy doesn't let the topic send gets nothing**, as on AWS: the Subscribe
  dialog's "Let the topic send" is needed.
- **The subscription's dead-letter queue works:** with the endpoint queue deleted, the message
  reached the `RedrivePolicy` queue.
- **HTTP subscriptions stay pending:** no confirmation request reached a local listener, so there
  is no token to confirm with, and a pending subscription can't be unsubscribed
  (`InvalidParameter`). Email subscriptions stay pending too; Lambda ones are confirmed at once.
- **Removing settings** (a second check): an empty `FilterPolicy` removes the filter and its scope;
  an empty `RedrivePolicy` is refused (`InvalidParameter: RedrivePolicy: missing required value`),
  so a subscription's dead-letter queue can be changed, not removed.
- Topic and subscription attributes, tags, permissions, PublishBatch, `MessageStructure` `json`,
  FIFO (names, groups, deduplication, order, `SequenceNumber`) and the errors (`NotFound`,
  `InvalidParameter`, `BatchEntryIdsNotDistinct`) behave as AWS documents.

What the probe should look for, from the model and AWS's docs:

- Delivery at all: which protocols the emulator actually delivers to. SQS is known to work
  (the smoke test publishes to a queue); Lambda, HTTP/S and email are open. For email: does
  anything record the mail, as SES's sent page does for SES?
- The envelope an SQS subscriber gets without raw delivery: `Type`, `MessageId` (the one
  `Publish` returned), `TopicArn`, `Subject`, `Message`, `Timestamp`, `SignatureVersion`,
  `Signature`, `SigningCertURL`, `UnsubscribeURL` (and which host the URLs name), and
  `MessageAttributes` as `{Type, Value}`. With raw delivery: the bare body, and the message
  attributes as SQS message attributes.
- Filter policies: whether the emulator applies them at all, on attributes (string lists,
  numeric ranges) and on the body (`FilterPolicyScope` `MessageBody`), whether a message
  without attributes is dropped, whether an invalid policy is refused, and whether an empty
  policy removes the filter. This decides how far a console can say where a message went.
- The queue policy: whether delivery to a queue whose policy doesn't let the topic send is
  withheld, as on AWS. The current Subscribe dialog's "Let the topic send" switch assumes so.
- Subscriptions: a same-account SQS subscription confirmed at once; subscribing the same
  endpoint twice returns the same ARN; `ReturnSubscriptionArn`; the counts
  `SubscriptionsConfirmed` and `SubscriptionsPending` following along; a pending subscription
  listed as `PendingConfirmation`; `Unsubscribe` on that refused.
- Confirming an HTTP subscription locally: does a `SubscriptionConfirmation` POST with a
  `Token` and `SubscribeURL` reach a local server, does `ConfirmSubscription` with it work, and
  is a wrong token refused? If no token reaches the endpoint, how a person can confirm.
- The subscription's dead-letter queue: does an undeliverable message (its queue deleted) end
  up in the `RedrivePolicy` queue?
- Topic attributes: the defaults (`Policy`, `EffectiveDeliveryPolicy`, `Owner`, counts,
  `SignatureVersion`, `TracingConfig`), `SetTopicAttributes` for `DisplayName`,
  `TracingConfig`, `DeliveryPolicy`, and an unknown name refused; `AddPermission` and
  `RemovePermission` editing `Policy`.
- `CreateTopic`: idempotent for the same name and attributes, `InvalidParameter` for other
  attributes or a bad name; tags at create and through `TagResource` and `UntagResource`.
- `ListTopics`, `ListSubscriptions`, `ListSubscriptionsByTopic`: `NextToken` paging (AWS pages
  at 100).
- `PublishBatch`: per-entry `Successful` and `Failed`, `BatchEntryIdsNotDistinct` for repeated
  IDs. `MessageStructure` `json`: the `sqs` key's message reaches a queue, and a message
  without `default` is refused.
- FIFO: `.fifo` required with `FifoTopic`; a FIFO queue refused on a standard topic; a missing
  group or deduplication ID refused; a repeated deduplication ID or body (with content-based
  deduplication) delivered once; order kept; `SequenceNumber` returned; `ArchivePolicy` kept.
- Errors by name: `NotFound` for a missing topic or subscription, `InvalidParameter`; and
  whether deleting a topic removes its subscriptions and is idempotent.

The probe script, to run (then run again on a new release):

```sh
#!/usr/bin/env bash
# Probes SNS on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-sns.sh
set -uo pipefail

tmp="$(mktemp -d)"
sns() { aws sns "$@" --output json 2>&1; }
sqs() { aws sqs "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
queue_arn() {
  aws sqs get-queue-attributes --queue-url "$1" --attribute-names QueueArn --output json |
    jq -r .Attributes.QueueArn
}
# Message attributes as --message-attributes takes them: kind (String) and n (Number).
kind_n() {
  jq -nc --arg k "$1" --arg n "$2" \
    '{kind: {DataType: "String", StringValue: $k}, n: {DataType: "Number", StringValue: $n}}'
}
# A queue's URL and ARN, with a policy that lets any topic of this account send to it.
queue() {
  local url arn
  url="$(aws sqs create-queue --queue-name "$1" ${2:+--attributes "$2"} --output json |
    jq -r .QueueUrl)"
  arn="$(queue_arn "$url")"
  jq -n --arg q "$arn" '{Policy: ({Version: "2012-10-17", Statement: [{Effect: "Allow",
    Principal: {Service: "sns.amazonaws.com"}, Action: "sqs:SendMessage",
    Resource: $q}]} | tojson)}' \
    >"$tmp/policy.json"
  aws sqs set-queue-attributes --queue-url "$url" --attributes "file://$tmp/policy.json"
  printf '%s %s\n' "$url" "$arn"
}
# Every message available in a queue, received and deleted, as JSON.
drain() {
  aws sqs receive-message --queue-url "$1" --max-number-of-messages 10 --wait-time-seconds 2 \
    --message-attribute-names All --message-system-attribute-names All --output json |
    tee "$tmp/received.json" | jq '[.Messages[]? | {Body, MessageAttributes}]'
  jq -r '.Messages[]?.ReceiptHandle' "$tmp/received.json" | while read -r h; do
    aws sqs delete-message --queue-url "$1" --receipt-handle "$h"
  done
}
# A subscription's attributes, as a file for --attributes.
attrs() { jq -n "$@" >"$tmp/attrs.json"; echo "file://$tmp/attrs.json"; }

step "CreateTopic with a display name and tags; again with the same name (idempotent)"
t="$(aws sns create-topic --name probe-orders --attributes DisplayName=Orders \
  --tags Key=env,Value=dev Key=team,Value=probe --output json | jq -r .TopicArn)"
echo "$t"
check "ARN is arn:aws:sns:<region>:<account>:probe-orders"
sns create-topic --name probe-orders --attributes DisplayName=Orders
check "same name and attributes: AWS returns the same ARN"
sns create-topic --name probe-orders --attributes DisplayName=Other
check "same name, other attributes: AWS fails with InvalidParameter"
sns create-topic --name 'bad name!'
check "a name with a space or '!': AWS fails with InvalidParameter"

step "ListTopics: paging with NextToken (AWS pages at 100)"
for i in $(seq 1 3); do sns create-topic --name "probe-page-$i" >/dev/null; done
sns list-topics --no-paginate --query 'Topics[].TopicArn'
check "every topic listed; NextToken absent below 100 topics"

step "GetTopicAttributes: defaults"
sns get-topic-attributes --topic-arn "$t"
check "TopicArn, Owner, DisplayName, Policy (the default policy, aws:SourceOwner),"
check "EffectiveDeliveryPolicy, SubscriptionsConfirmed/Pending/Deleted as \"0\","
check "SignatureVersion and TracingConfig, or their absence meaning 1 and PassThrough"

step "SetTopicAttributes: DisplayName, TracingConfig, DeliveryPolicy, Policy"
sns set-topic-attributes --topic-arn "$t" --attribute-name DisplayName --attribute-value "Orders 2"
sns set-topic-attributes --topic-arn "$t" --attribute-name TracingConfig --attribute-value Active
sns set-topic-attributes --topic-arn "$t" --attribute-name DeliveryPolicy --attribute-value \
  '{"http":{"defaultHealthyRetryPolicy":{"numRetries":3,"minDelayTarget":1,"maxDelayTarget":5}}}'
sns set-topic-attributes --topic-arn "$t" --attribute-name Nope --attribute-value x
check "an unknown attribute name: AWS fails with InvalidParameter"
sns get-topic-attributes --topic-arn "$t" \
  --query 'Attributes.[DisplayName,TracingConfig,DeliveryPolicy]'

step "Tags: ListTagsForResource, TagResource, UntagResource"
sns list-tags-for-resource --resource-arn "$t"
sns tag-resource --resource-arn "$t" --tags Key=owner,Value=probe
sns untag-resource --resource-arn "$t" --tag-keys team
sns list-tags-for-resource --resource-arn "$t"

step "AddPermission and RemovePermission edit the topic's Policy by label"
sns add-permission --topic-arn "$t" --label probe-publish --aws-account-id 111122223333 \
  --action-name Publish
sns get-topic-attributes --topic-arn "$t" --query Attributes.Policy
sns remove-permission --topic-arn "$t" --label probe-publish
sns get-topic-attributes --topic-arn "$t" --query Attributes.Policy

step "Subscribe an SQS queue (envelope), ReturnSubscriptionArn; counts"
read -r q qarn < <(queue probe-envelope)
s="$(aws sns subscribe --topic-arn "$t" --protocol sqs --notification-endpoint "$qarn" \
  --return-subscription-arn --output json | jq -r .SubscriptionArn)"
echo "$s"
check "a real subscription ARN (topic ARN plus an ID), confirmed at once (same account)"
sns subscribe --topic-arn "$t" --protocol sqs --notification-endpoint "$qarn"
check "subscribing the same endpoint again: AWS returns the same subscription ARN"
sns get-topic-attributes --topic-arn "$t" \
  --query 'Attributes.[SubscriptionsConfirmed,SubscriptionsPending]'
check "1 confirmed, 0 pending"

step "GetSubscriptionAttributes: defaults"
sns get-subscription-attributes --subscription-arn "$s"
check "Protocol, Endpoint, TopicArn, Owner, PendingConfirmation false,"
check "ConfirmationWasAuthenticated true, RawMessageDelivery false, EffectiveDeliveryPolicy"

step "Publish with a subject and message attributes; the queue gets SNS's envelope"
m="$(aws sns publish --topic-arn "$t" --subject "New order" --message '{"order": 1}' \
  --message-attributes "$(kind_n paid 7 | jq -c \
    '. + {tags: {DataType: "String.Array", StringValue: (["a", "b"] | tojson)}}')" \
  --output json | jq -r .MessageId)"
echo "MessageId: $m"
drain "$q"
check "Body is JSON: Type Notification, MessageId equal to the one above, TopicArn, Subject,"
check "Message (the text as sent), Timestamp, SignatureVersion, Signature, SigningCertURL,"
check "UnsubscribeURL (which host?), MessageAttributes with Type and Value per attribute"

step "Raw message delivery: the queue gets the bare body, attributes as SQS attributes"
read -r qr qrarn < <(queue probe-raw)
sr="$(aws sns subscribe --topic-arn "$t" --protocol sqs --notification-endpoint "$qrarn" \
  --attributes RawMessageDelivery=true --return-subscription-arn --output json |
  jq -r .SubscriptionArn)"
sns publish --topic-arn "$t" --message 'raw body' \
  --message-attributes '{"kind":{"DataType":"String","StringValue":"paid"}}' >/dev/null
drain "$qr"
check "Body is exactly 'raw body'; MessageAttributes has kind (AWS keeps up to 10)"

step "Filter policy on message attributes: a match and a miss"
read -r qf qfarn < <(queue probe-filter)
sf="$(aws sns subscribe --topic-arn "$t" --protocol sqs --notification-endpoint "$qfarn" \
  --attributes "$(attrs '{FilterPolicy: ({kind: ["paid"], n: [{numeric: [">", 5]}]} | tojson)}')" \
  --return-subscription-arn --output json | jq -r .SubscriptionArn)"
sns publish --topic-arn "$t" --message match \
  --message-attributes "$(kind_n paid 7)" >/dev/null
sns publish --topic-arn "$t" --message miss \
  --message-attributes "$(kind_n refund 7)" >/dev/null
sns publish --topic-arn "$t" --message no-attributes >/dev/null
drain "$qf" | jq '[.[].Body | fromjson | .Message]'
check "only 'match' arrives; FilterPolicyScope reads MessageAttributes"
sns get-subscription-attributes --subscription-arn "$sf" \
  --query 'Attributes.[FilterPolicy,FilterPolicyScope]'

step "Filter policy on the message body (FilterPolicyScope MessageBody)"
sns set-subscription-attributes --subscription-arn "$sf" --attribute-name FilterPolicyScope \
  --attribute-value MessageBody
sns set-subscription-attributes --subscription-arn "$sf" --attribute-name FilterPolicy \
  --attribute-value '{"order":{"status":["paid"]}}'
sns publish --topic-arn "$t" --message '{"order":{"status":"paid","id":1}}' >/dev/null
sns publish --topic-arn "$t" --message '{"order":{"status":"open","id":2}}' >/dev/null
sns publish --topic-arn "$t" --message 'not json' >/dev/null
drain "$qf" | jq '[.[].Body | fromjson | .Message]'
check "only the paid order arrives"
sns set-subscription-attributes --subscription-arn "$sf" --attribute-name FilterPolicy \
  --attribute-value '{"kind": "paid"}'
check "an invalid policy (a value that isn't a list): AWS fails with InvalidParameter"
sns set-subscription-attributes --subscription-arn "$sf" --attribute-name FilterPolicy \
  --attribute-value ''
check "an empty FilterPolicy removes the filter (AWS); the attribute disappears"

step "A queue without a policy letting the topic send"
nq="$(aws sqs create-queue --queue-name probe-no-policy --output json | jq -r .QueueUrl)"
nqarn="$(queue_arn "$nq")"
sns subscribe --topic-arn "$t" --protocol sqs --notification-endpoint "$nqarn" >/dev/null
sns publish --topic-arn "$t" --message to-no-policy >/dev/null
drain "$nq" | jq length
check "AWS delivers nothing (SNS lacks sqs:SendMessage); the current console assumes the same"

step "Subscription dead-letter queue (RedrivePolicy): the endpoint queue is gone"
read -r qd qdarn < <(queue probe-sub-dlq)
read -r qg qgarn < <(queue probe-gone)
sg="$(aws sns subscribe --topic-arn "$t" --protocol sqs --notification-endpoint "$qgarn" \
  --attributes "$(attrs --arg d "$qdarn" '{RedrivePolicy: ({deadLetterTargetArn: $d} | tojson)}')" \
  --return-subscription-arn --output json | jq -r .SubscriptionArn)"
sns get-subscription-attributes --subscription-arn "$sg" --query Attributes.RedrivePolicy
sqs delete-queue --queue-url "$qg"
sns publish --topic-arn "$t" --message to-gone-queue >/dev/null
sleep 3
drain "$qd" | jq '[.[].Body]'
check "AWS moves the undeliverable message to the dead-letter queue (after retries; may be slow)"

step "HTTP subscription: confirmation message, token, ConfirmSubscription"
port=$((20000 + RANDOM % 20000))
# A listener that logs each POST as "<message type> <body>" (node: the dev shell has no Python).
cat >"$tmp/listen.mjs" <<'JS'
import { appendFileSync } from "node:fs"
import { createServer } from "node:http"
const [port, log] = process.argv.slice(2)
createServer((req, res) => {
  let body = ""
  req.on("data", (chunk) => (body += chunk))
  req.on("end", () => {
    const type = req.headers["x-amz-sns-message-type"] ?? "-"
    appendFileSync(log, `${type} ${body.replaceAll("\n", " ")}\n`)
    res.end()
  })
}).listen(Number(port), "127.0.0.1")
JS
node "$tmp/listen.mjs" "$port" "$tmp/http.log" &
listener=$!
sleep 1
sns subscribe --topic-arn "$t" --protocol http --notification-endpoint "http://127.0.0.1:$port/sns"
check "AWS answers 'pending confirmation' without ReturnSubscriptionArn"
sleep 3
cat "$tmp/http.log" 2>/dev/null
check "a SubscriptionConfirmation POST with Token, SubscribeURL (which host?), Message"
sns list-subscriptions-by-topic --topic-arn "$t" \
  --query 'Subscriptions[].[Protocol,SubscriptionArn]'
check "the http subscription's ARN reads PendingConfirmation"
token="$(grep -m1 SubscriptionConfirmation "$tmp/http.log" | cut -d' ' -f2- | jq -r .Token)"
if [ -n "$token" ] && [ "$token" != null ]; then
  sns confirm-subscription --topic-arn "$t" --token "$token"
  sns publish --topic-arn "$t" --message to-http >/dev/null
  sleep 2
  tail -n 1 "$tmp/http.log"
  check "a Notification POST with the message after confirming"
else
  check "no confirmation token reached the endpoint: how does a local HTTP subscription confirm?"
fi
sns confirm-subscription --topic-arn "$t" --token not-a-token
check "a wrong token: AWS fails with InvalidParameter"
kill "$listener" 2>/dev/null

step "Email and Lambda subscriptions"
sns subscribe --topic-arn "$t" --protocol email --notification-endpoint someone@example.com \
  --return-subscription-arn
check "pending; does anything record the confirmation mail (SES's sent page)?"
sns subscribe --topic-arn "$t" --protocol lambda --return-subscription-arn \
  --notification-endpoint "arn:aws:lambda:us-east-1:000000000000:function:probe-missing"
check "AWS accepts a Lambda ARN without checking it exists; confirmed at once"
sns get-topic-attributes --topic-arn "$t" \
  --query 'Attributes.[SubscriptionsConfirmed,SubscriptionsPending]'

step "ListSubscriptions (every topic), ListSubscriptionsByTopic paging"
sns list-subscriptions --query 'Subscriptions[].[TopicArn,Protocol,Endpoint,SubscriptionArn]'
sns list-subscriptions-by-topic --topic-arn "$t" --no-paginate \
  --query '{n: length(Subscriptions), next: NextToken}'
check "AWS pages at 100; pending subscriptions listed with ARN PendingConfirmation"

step "Unsubscribe; a pending subscription can't be unsubscribed by ARN"
sns unsubscribe --subscription-arn "$sr"
sns unsubscribe --subscription-arn PendingConfirmation
check "AWS fails with InvalidParameter"
sns get-subscription-attributes --subscription-arn "$sr"
check "after unsubscribing: AWS fails with NotFound"

step "PublishBatch: three entries, then a repeated Id"
sns publish-batch --topic-arn "$t" --publish-batch-request-entries \
  Id=a,Message=batch-a Id=b,Message=batch-b Id=c,Message=batch-c
check "Successful lists a, b and c with MessageIds; Failed is empty"
sns publish-batch --topic-arn "$t" --publish-batch-request-entries Id=x,Message=1 Id=x,Message=2
check "AWS fails with BatchEntryIdsNotDistinct"
drain "$q" | jq '[.[].Body | fromjson | .Message]'
check "the envelope queue got batch-a, batch-b and batch-c"

step "Publish with MessageStructure json: a message per protocol"
sns publish --topic-arn "$t" --message-structure json \
  --message '{"default": "for everyone", "sqs": "for queues"}' >/dev/null
drain "$q" | jq '[.[].Body | fromjson | .Message]'
check "the queue gets 'for queues'"
sns publish --topic-arn "$t" --message-structure json --message '{"sqs": "no default"}'
check "no default key: AWS fails with InvalidParameter"

step "FIFO topic: name, group, deduplication, order"
f="$(aws sns create-topic --name probe.fifo --attributes FifoTopic=true --output json |
  jq -r .TopicArn)"
sns create-topic --name probe-fifo-no-suffix --attributes FifoTopic=true
check "FifoTopic without .fifo: AWS fails with InvalidParameter"
read -r qs qsarn < <(queue probe-standard-for-fifo)
sns subscribe --topic-arn "$f" --protocol sqs --notification-endpoint "$qsarn"
check "a standard queue on a FIFO topic: AWS allows it (order not kept)"
read -r qff qffarn < <(queue probe-in.fifo FifoQueue=true,ContentBasedDeduplication=true)
sns subscribe --topic-arn "$f" --protocol sqs --notification-endpoint "$qffarn" >/dev/null
sns subscribe --topic-arn "$t" --protocol sqs --notification-endpoint "$qffarn"
check "a FIFO queue on a standard topic: AWS fails with InvalidParameter"
sns publish --topic-arn "$f" --message one
check "no MessageGroupId: AWS fails with InvalidParameter"
sns publish --topic-arn "$f" --message one --message-group-id g
check "no MessageDeduplicationId and no ContentBasedDeduplication: AWS fails with InvalidParameter"
sns publish --topic-arn "$f" --message one --message-group-id g --message-deduplication-id d1
sns publish --topic-arn "$f" --message one-again --message-group-id g --message-deduplication-id d1
sns publish --topic-arn "$f" --message two --message-group-id g --message-deduplication-id d2
check "SequenceNumber in each output"
drain "$qff" | jq '[.[].Body | fromjson | .Message]'
check "one, two in order; one-again dropped as a duplicate"
sns set-topic-attributes --topic-arn "$f" --attribute-name ContentBasedDeduplication \
  --attribute-value true
sns publish --topic-arn "$f" --message same --message-group-id g >/dev/null
sns publish --topic-arn "$f" --message same --message-group-id g >/dev/null
drain "$qff" | jq length
check "1: the second is deduplicated by its body"
sns set-topic-attributes --topic-arn "$f" --attribute-name ArchivePolicy \
  --attribute-value '{"MessageRetentionPeriod":"7"}'
sns get-topic-attributes --topic-arn "$f" --query 'Attributes.[ArchivePolicy,BeginningArchiveTime]'
check "archive policy kept (FIFO only); replay is rare locally"

step "Errors on a missing topic"
missing="${t%:*}:probe-missing"
sns publish --topic-arn "$missing" --message x
sns get-topic-attributes --topic-arn "$missing"
check "AWS fails with NotFound for both"

step "DeleteTopic: its subscriptions go with it; deleting again"
sns delete-topic --topic-arn "$t"
sns list-subscriptions --query "Subscriptions[?TopicArn=='$t'] | length(@)"
check "0 (AWS deletes them asynchronously)"
sns delete-topic --topic-arn "$t"
check "deleting a deleted topic: AWS succeeds (idempotent)"

step "Clean up"
for arn in $(aws sns list-topics --output json | jq -r '.Topics[].TopicArn'); do
  sns delete-topic --topic-arn "$arn" >/dev/null
done
for u in $(aws sqs list-queues --queue-name-prefix probe --output json | jq -r '.QueueUrls[]?'); do
  sqs delete-queue --queue-url "$u" >/dev/null
done
sns list-topics
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** ListTopics, GetTopicAttributes, CreateTopic, DeleteTopic (Topics); Publish,
  ListSubscriptionsByTopic, GetSubscriptionAttributes, Subscribe, Unsubscribe (a topic's page).
- **Common:** SetSubscriptionAttributes (filter policy and scope, raw delivery, dead-letter
  queue), SetTopicAttributes (display name, tracing, access policy), ListTagsForResource,
  TagResource, UntagResource (a topic's page); ListSubscriptions (Subscriptions); SQS's
  GetQueueAttributes and SetQueueAttributes (letting a topic send), Lambda's ListFunctions (the
  Subscribe dialog).
- **Left out:** ConfirmSubscription (no token reaches a local endpoint; the probe), PublishBatch
  (Publish again is enough here), AddPermission and RemovePermission (the access policy's editor
  covers them), platform applications, SMS sandbox, data protection policies (rare or
  production-only). All stay in the generic console.

### Workflows

- Publish and see where it went: body (JSON checked and formatted), subject, typed attributes
  (`String`, `Number`, `String.Array`, `Binary`), a message per protocol, FIFO group and
  deduplication ID; then one line per subscription: delivered to a queue (a link), filtered out
  by its filter policy, sent to another endpoint, or pending (Publish; the console checks each
  filter policy against the message itself, as the release does). The form keeps the last
  message while the app runs.
- See and change a subscription: filter policy (formatted, with its scope), raw delivery and
  dead-letter queue as columns; Edit sets them (GetSubscriptionAttributes,
  SetSubscriptionAttributes).
- Subscribe a queue (letting the topic send) or a Lambda function picked from the instance, or
  any endpoint typed, with a filter policy and raw delivery from the start (Subscribe).
- Read and change a topic's settings: display name, tracing, access policy; KMS key, delivery
  policy and owner read-only; tags (SetTopicAttributes, tag operations).
- Topics at a glance: type, display name, confirmed and pending counts, copy ARN.
- What feeds a queue or function: every subscription across topics on one page.
- Pending HTTP and email subscriptions say why they wait and that they can't be removed here.

### Layouts

A. **Topics, a topic, and Subscriptions (recommended).** `/sns/topics` (Topics),
   `/sns/topics/$topic`, `/sns/subscriptions` (Subscriptions). The topic's page keeps its
   header actions (Publish, Subscribe) and gains Settings, Subscriptions with their settings, and
   Tags. Topics moves from `/sns` so the two pages are siblings (a test enforces it). Resembles
   the current console and SQS's queue page.

```
SNS / orders                                   [Publish] [Subscribe] [Delete]
arn:aws:sns:us-east-1:000000000000:orders [copy]
Settings: Standard · Display name Orders [Edit] · Tracing PassThrough · KMS key —
Subscriptions
  Protocol Endpoint      Filter policy         Raw  DLQ        Status
  sqs      orders-queue  {"kind":["paid"]} ▸   on   orders-dlq Confirmed [Edit][Unsubscribe]
Access policy ▸   Tags
```

```
Publish → Published 1d2c…:
  orders-queue (sqs)   delivered: open the queue
  audit-fn (lambda)    filtered out: kind isn't "refund"
  http://127.0.0.1…    pending: never delivered
```

B. **Topic tabs** (Subscriptions, Publish, Settings, Tags) like AWS's topic page. Publish as a
   tab keeps the last message in view, but splits "publish, then see the subscriptions" across
   two tabs.

C. **A message lab:** one page with a topic picker, the form and the delivery list, beside the
   topic pages. Fastest for repeated tests, but a second place to publish from.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). The filter policy check covers AWS's
operators (exact, prefix, suffix, anything-but, numeric, exists, equals-ignore-case, `$or`,
nested keys for the body); one it doesn't know shows "can't tell" rather than a guess. No new
term; `@aws-sdk/client-sns` was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- Routes: Topics moved to `/sns/topics` and a topic to `/sns/topics/$topic` (links from EventBridge,
  SQS, CloudFormation and CloudTrail follow); Subscriptions at `/sns/subscriptions`.
- `features/sns/filter-policy.ts`: a filter policy checked against a message (exact strings,
  numbers, prefix, suffix, equals-ignore-case, anything-but, numeric ranges, exists, `$or`,
  nested body keys, String.Array items); another operator is "can't tell".
- `features/sns/message.ts`: typed attributes checked as SNS checks them, a message per protocol.
  `subscription-settings.ts`: filter policies checked and formatted, the redrive policy.
- `publish-dialog.tsx`: typed attributes, Format JSON, a message per protocol, the form kept for
  Publish again, and "Where it went": one line per subscription (delivered to a queue with a
  link, filtered out with the reason, sent, or pending).
- `topic-page.tsx`: Settings (type, display name editable, tracing, KMS key, owner, counts, the
  delivery policy), Subscriptions with filter policy, raw delivery and dead-letter queue, Edit
  (`subscription-dialog.tsx`, sending only what changed), Lambda endpoints linking to their
  function, Access policy (edit as JSON), Tags. `subscribe-dialog.tsx`: a Lambda function picker,
  a filter policy and raw delivery from the start. `topics-page.tsx`: type, display name, counts,
  copy ARN. `create-topic-dialog.tsx`: a display name.
- Tests: `test/sns-filter-policy.test.ts`, `sns-message.test.ts`, `sns-subscription-settings.test.ts`,
  `sns-map.test.ts`. Smoke: subscribe with a filter policy, publish a matching attribute, "delivered
  to the queue", the Subscriptions page.

Left for the next iteration:

- Deleting several topics at once, and PublishBatch.
- Topic KMS key and delivery policy editing (read-only today).

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
