# SQS console (`sqs`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Application Integration · Custom console: Queues (`/sqs`: a
name filter, counts, dead-letter queues, copy URL, create, purge, delete) and a queue's page
(`/sqs/$queue`, its tab in `?tab=`: counts above tabs for Messages, Settings, Dead-letter queue
with redrive, Consumers and producers, and Tags)

## Research

### Model

23 operations, all 23 implemented (JSON 1.0 with `awsQueryCompatible`, API 2012-11-05). The
model binds no model resources; a queue is addressed by its URL (`QueueUrl`), except for message
move tasks, which take ARNs. Nothing a console wants is not implemented.

The nouns that matter for a console:

- Queue: `CreateQueue` (with `Attributes` and `tags`), `ListQueues` (paginated, with a name
  prefix), `GetQueueUrl`, `DeleteQueue`, `PurgeQueue`
- QueueAttribute: `GetQueueAttributes`, `SetQueueAttributes`. Everything about a queue is an
  attribute (22 names in the model's `QueueAttributeName`): counts
  (`ApproximateNumberOfMessages`, `…NotVisible`, `…Delayed`), settings (`VisibilityTimeout`,
  `MessageRetentionPeriod`, `DelaySeconds`, `MaximumMessageSize`,
  `ReceiveMessageWaitTimeSeconds`), FIFO (`FifoQueue`, `ContentBasedDeduplication`,
  `DeduplicationScope`, `FifoThroughputLimit`), dead-letter (`RedrivePolicy`,
  `RedriveAllowPolicy`), access (`Policy`), encryption (`SqsManagedSseEnabled`,
  `KmsMasterKeyId`, `KmsDataKeyReusePeriodSeconds`), and `QueueArn`, `CreatedTimestamp`,
  `LastModifiedTimestamp`. JSON-valued attributes (`Policy`, `RedrivePolicy`,
  `RedriveAllowPolicy`) are strings holding JSON.
- Message: `SendMessage` (`MessageAttributes`, `DelaySeconds`, `MessageGroupId`,
  `MessageDeduplicationId`), `ReceiveMessage` (`MaxNumberOfMessages` up to 10,
  `VisibilityTimeout`, `WaitTimeSeconds`, `MessageSystemAttributeNames`), `DeleteMessage`,
  `ChangeMessageVisibility`; the batch forms `SendMessageBatch`, `DeleteMessageBatch`,
  `ChangeMessageVisibilityBatch` (up to 10 entries, per-entry failures). System attributes a
  receive can return: `SentTimestamp`, `ApproximateReceiveCount`,
  `ApproximateFirstReceiveTimestamp`, `SequenceNumber`, `MessageGroupId`,
  `MessageDeduplicationId`, `SenderId`, `AWSTraceHeader`, `DeadLetterQueueSourceArn`.
- DeadLetterSourceQueue: `ListDeadLetterSourceQueues` (paginated): the queues whose
  `RedrivePolicy` points at a dead-letter queue.
- MessageMoveTask: `StartMessageMoveTask` (source ARN, optional destination ARN, optional
  `MaxNumberOfMessagesPerSecond`), `ListMessageMoveTasks` (the 10 most recent for a source),
  `CancelMessageMoveTask`. This is the API behind AWS's "DLQ redrive".
- QueueTag: `ListQueueTags`, `TagQueue`, `UntagQueue`.
- Permission: `AddPermission`, `RemovePermission`, which edit the `Policy` attribute by label.

Resource types: `AWS::SQS::Queue`, `AWS::SQS::QueuePolicy` and `AWS::SQS::QueueInlinePolicy`
are all created.

### Console before iteration 1

Two pages, from `src/frontend/src/features/sqs/` and `src/frontend/src/api/sqs/`:

- **Queues** (`/sqs`): a table of name and URL, from `ListQueues` (all pages); Create queue (a
  name and a FIFO switch that adds `.fifo`); Delete per row, confirmed.
- **A queue** (`/sqs/$queue`, by name, through `GetQueueUrl` and `GetQueueAttributes`, polled
  every 5 s): the URL; three counts (available, in flight, delayed); a line with the
  visibility timeout and retention; Send message (a body, plus a delay for a standard queue or
  a message group for a FIFO queue); Purge, confirmed; "Show messages" (one `ReceiveMessage`
  of up to 10 with a visibility timeout of 0, then `ChangeMessageVisibilityBatch` back to 0
  because release 1.0.1046 ignored a timeout of 0); "Receive as a consumer" with a chosen
  visibility timeout; each message as a card with its ID, raw body and attributes, and Delete.

What's missing or awkward, measured against the use cases below:

- **Queue list:** no counts, no type (standard or FIFO), no sign of which queues are
  dead-letter queues or have one, no filter. A person can't see where messages are piling up
  without opening each queue.
- **Settings:** the queue page shows only the visibility timeout and retention. It doesn't show
  the dead-letter queue, `maxReceiveCount`, delay, wait time, maximum size, FIFO deduplication,
  the access policy (who may send: SNS, EventBridge), encryption, ARN, created time or tags,
  and none of them can be edited. These are what a stack sets.
- **Dead-letter queues:** nothing. No link from a queue to its dead-letter queue or back
  (`ListDeadLetterSourceQueues`), no redrive (`StartMessageMoveTask`), no task status.
- **Sending:** no message attributes, which SNS filter policies and many consumers read. A
  FIFO queue gets no deduplication ID field, so a send to a FIFO queue without content-based
  deduplication fails (as AWS documents; the probe checks the emulator). Create queue offers no
  content-based deduplication. No way to send several messages at once (batch or repeat).
- **Create queue:** a name and FIFO only: no visibility timeout, delay, retention, wait time,
  dead-letter queue or tags. Anything else goes through the generic console.
- **Reading messages:** one receive of at most 10, so a queue with more shows only a sample;
  no long poll. Bodies are raw text, not formatted JSON. System attributes are mixed in with
  message attributes, and timestamps show as epoch milliseconds. The receive count, which
  decides when a message goes to the dead-letter queue, isn't called out. Each message is a
  tall card, so 10 fill the screen.
- **Acting on messages:** delete one at a time only; no change of visibility, no "send again"
  or move to another queue.
- **Consumers and producers:** no sign of a Lambda trigger (an event source mapping on the
  queue) or an SNS subscription delivering to it, though the Lambda and SNS consoles exist.
- **Small things:** no copy buttons for the URL or ARN; the comment about 1.0.1046's
  `VisibilityTimeout` 0 quirk needs re-checking on 1.0.1296 (the probe does).

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| SendMessage | 9,872 (other SDKs have a `SendMessageCommand` too) | 903,168 (chat bots) |
| ReceiveMessage | 3,456 | 62,208 |
| DeleteMessage | 3,124 | |
| CreateQueue | 1,688 | 30,176 (other queue libraries) |
| GetQueueAttributes | 1,640 | |
| GetQueueUrl | 1,164 | 5,120 |
| SendMessageBatch | 1,000 | 3,096 |
| ChangeMessageVisibility | 838 | |
| DeleteQueue | 710 | |
| ListQueues | 571 | |
| DeleteMessageBatch | 417 | |
| PurgeQueue | 354 | 3,864 |
| SetQueueAttributes | 343 | |
| ListQueueTags | 113 | |
| ChangeMessageVisibilityBatch | 112 | |
| TagQueue | 102 | |
| StartMessageMoveTask | 75 | 142 |
| ListDeadLetterSourceQueues | 72 | |
| ListMessageMoveTasks | 55 | |

Counts are GitHub's estimates, with forks, vendored code and tests; the Python counts for
`send_message(` and `create_queue(` match unrelated libraries and say little.

- **AWS's SDK examples** (JavaScript v3, read from the code library page; the
  `awsdocs/aws-doc-sdk-examples` repository itself wasn't reachable from this session): actions
  for CreateQueue (with `DelaySeconds`, retention, long polling), SendMessage (with a delay and
  message attributes), ReceiveMessage (and a long-polling variant with `WaitTimeSeconds` 20),
  DeleteMessage, DeleteMessageBatch, ChangeMessageVisibility, GetQueueAttributes, GetQueueUrl,
  ListQueues, SetQueueAttributes (delay, long polling, and a dead-letter queue through
  `RedrivePolicy`), DeleteQueue. The "topics and queues" scenario: SNS CreateTopic, SQS
  CreateQueue, GetQueueAttributes (`QueueArn`), SetQueueAttributes (a `Policy` letting the
  topic send), SNS Subscribe and Publish, SQS ReceiveMessage, DeleteMessageBatch, then clean up.
  [javascript_3_sqs_code_examples](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_sqs_code_examples.html)
- **The CDK:** `sqs.Queue` makes an `AWS::SQS::Queue`; queues are encrypted with SSE-SQS by
  default; `enforceSSL` adds a statement to the queue's policy (an `AWS::SQS::QueuePolicy`,
  unverified); `fifo`, a `.fifo` name or a FIFO setting makes a FIFO queue;
  `redriveAllowPolicy` limits which sources may use it as a dead-letter queue.
  [aws_sqs readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_sqs-readme.html).
  From general knowledge (unverified): `deadLetterQueue: { queue, maxReceiveCount }` writes a
  `RedrivePolicy`; SNS's `SqsSubscription` adds a policy statement letting the topic send;
  Lambda's `SqsEventSource` makes an event source mapping (Lambda's, not SQS's); a plain queue
  needs no custom resource. So a deployed stack leaves queues with a dead-letter queue, a
  policy and a Lambda consumer, which is what a person then inspects.

Tiers:

- **Core:** ListQueues, GetQueueUrl, GetQueueAttributes, CreateQueue, DeleteQueue,
  SendMessage, ReceiveMessage, DeleteMessage, PurgeQueue. The top of every count, the SDK
  examples, and what testing a consumer locally needs.
- **Common:** SetQueueAttributes (settings, a dead-letter queue, a policy; 343, and in two SDK
  examples); SendMessageBatch (1,000); DeleteMessageBatch; ChangeMessageVisibility (838); the
  dead-letter tools: ListDeadLetterSourceQueues, StartMessageMoveTask, ListMessageMoveTasks,
  CancelMessageMoveTask (low counts, but redriving after a fix is the dead-letter queue's
  whole point, and AWS's console makes it a headline action); tags (cheap to show).
- **Rare or production-only:** AddPermission and RemovePermission (AWS recommends policies
  instead, and a local instance hardly checks them), KMS settings
  (`KmsMasterKeyId`, `KmsDataKeyReusePeriodSeconds`), high-throughput FIFO
  (`DeduplicationScope`, `FifoThroughputLimit`), ChangeMessageVisibilityBatch: little meaning
  on a local instance. They stay reachable from the generic console.

### Use cases

For a person running the emulator locally, most frequent first:

1. See what's in a queue their code or a stack sent to: the messages' bodies (usually JSON),
   attributes, sent time and receive count, without taking them from the consumer under test.
2. Watch a flow: see where messages are piling up across queues (available, in flight,
   delayed, in a dead-letter queue) while their code runs, without opening each queue.
3. Trigger a flow: send a message (JSON, with message attributes; a group and deduplication ID
   on FIFO), sometimes several, to wake a Lambda or a worker, then watch the counts drain.
4. Debug failures: open the dead-letter queue, read the failed messages and where they came
   from, then redrive them to the source after fixing the code, and watch the task finish.
5. Check what a stack configured: visibility timeout, retention, delay, FIFO and
   deduplication, the dead-letter queue and `maxReceiveCount`, the access policy (can SNS or
   EventBridge send?), encryption, tags.
6. Reset state: purge a queue (or several), delete queues, delete chosen messages.
7. Act as a consumer by hand: receive with a visibility timeout, delete, or make a message
   visible again, to test what a consumer does with retries.
8. Hand a queue to other code: copy its URL or ARN for an environment variable or config.
9. Create a queue to test against, with a dead-letter queue and settings, then change them.

### How AWS presents it

Researched 2026-12-18 from the SQS developer guide; items marked (unverified) come from general
knowledge of the console, not from a page read. The guide's "Managing a queue" and
"Understanding the console" pages came back as abstracts only, without their tables or tabs.

- **Queues:** every queue in the region, with its type and "key attributes"; a Quick Actions
  menu per queue (send, view or delete messages, configure triggers, delete). Columns name,
  type, created, messages available, messages in flight, encryption, content-based
  deduplication (unverified as a set).
  [sqs-configure-overview](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-configure-overview.html)
- **Create queue:** Type (standard or FIFO; can't change later), Name; Configuration
  (visibility timeout 30 s, retention 4 days, delivery delay 0, maximum message size 1024 KiB,
  receive wait time 0); Access policy (Basic, generated from choices, or Advanced JSON);
  Redrive allow policy (allow all, by queue, deny all); Encryption (SSE-SQS by default);
  Dead-letter queue; Tags. FIFO adds content-based deduplication and "Enable high throughput
  FIFO".
  [creating-sqs-standard-queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/creating-sqs-standard-queues.html),
  [creating-sqs-fifo-queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/creating-sqs-fifo-queues.html)
- **Edit:** the same sections as create, everything but the type.
  [sqs-configure-edit-queue](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-configure-edit-queue.html)
- **A queue's page:** a Details section, then tabs: SNS subscriptions, Lambda triggers (the
  function and its state; "Configure Lambda function trigger"), Dead-letter queue, Monitoring,
  Tagging, Access policy, Encryption, Dead-letter queue redrive tasks (only Lambda triggers is
  confirmed by a page read; the rest unverified). Actions: Edit, Delete, Purge, Send and
  receive messages, Start DLQ redrive.
  [sqs-configure-lambda-function-trigger](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-configure-lambda-function-trigger.html)
- **Send and receive messages:** one page. Send: body; delivery delay (standard only); message
  group ID and an optional deduplication ID (FIFO); message attributes (name, String, Number or
  Binary, an optional custom type, value; "Add new attribute"); "View details" after sending.
  Receive: "Poll for messages" with a progress bar for the poll's duration (and poll settings,
  duration and maximum count, unverified); a list of message ID, sent date, size and receive
  count; select and Delete, confirmed; a message's details dialog with Body, Attributes and
  Details (unverified). Messages polled in the console "remain visible for re-retrieval".
  [step-receive-delete-message](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/step-receive-delete-message.html),
  [sqs-using-send-message-with-attributes](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-using-send-message-with-attributes.html)
- **Start DLQ redrive** (on a dead-letter queue): Message destination, "Redrive to source
  queue(s)" (the default) or "Redrive to custom destination" (an ARN of the same type);
  Velocity control, "System optimized" or "Custom max velocity" (up to 500 messages a second);
  "Redrive messages". The redrive section always shows the most recent task's status; "Cancel
  DLQ redrive" while it runs; messages already moved stay. From the DLQ's page, "Poll for
  messages" inspects a sample first.
  [sqs-configure-dead-letter-queue-redrive](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-configure-dead-letter-queue-redrive.html),
  [enhanced-dlq-management-sqs](https://aws.amazon.com/blogs/aws/enhanced-dlq-management-sqs/)

### How others present it

- **Azure Service Bus Explorer (portal):** two explicit modes. **Peek** is non-destructive
  ("Peek from start", up to 100, or from a sequence number); **Receive** is ReceiveAndDelete or
  PeekLock, and a locked message offers Complete, Defer, Abandon lock and Dead-letter. The
  queue and its DeadLetter subqueue are a switch on the same page, beside their counts. Send
  has a content type (text, XML, JSON), broker and custom properties, and **Repeat send**.
  **Re-send selected messages** copies chosen messages (editable) back in, the original kept,
  also from the dead-letter subqueue. Purge confirms by typing `purge`. Worth taking: peek and
  receive as clearly separate modes; the DLQ beside its queue; repeat send; re-send.
  [explorer](https://learn.microsoft.com/en-us/azure/service-bus-messaging/explorer)
- **Google Cloud Pub/Sub console:** a topic's Messages tab has "Publish message"; a
  subscription's Messages tab has "Pull", which shows each message's data and publish time,
  and warns that one pull may return nothing, so pull again. Whether pulled messages are
  acknowledged isn't said on the pages read. Nothing to take beyond the warning.
  [publish-receive-messages-console](https://docs.cloud.google.com/pubsub/docs/publish-receive-messages-console),
  [pull-messages](https://docs.cloud.google.com/pubsub/docs/pull-messages)
- **LocalStack:** a developer endpoint (`/_aws/sqs/messages`) returns every message, in flight
  and delayed included (`ShowInvisible`, `ShowDelayed`), each marked `IsVisible` and
  `IsDelayed`, without changing visibility or metrics. Worth taking as an idea only: the AWS
  Emulator has no such endpoint (unverified), so AWS Emulator UI must peek by receiving.
  [peeking-into-sqs-queues](https://blog.localstack.cloud/peeking-into-sqs-queues-locally-with-localstack-developer-endpoint/)
- **AWS Toolkit for JetBrains:** right-click a queue for View Messages, Send a message (FIFO:
  group ID and an optional deduplication ID, generated when omitted), Edit Queue Properties,
  Delete Queue. Worth taking: generate a deduplication ID when left empty.
  [sqs-queues](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/sqs-queues.html)
- **sqs-admin, sqs-insight, ElasticMQ's UI** (local tools): sqs-admin is "a minimal and
  lightweight UI" to create and manage queues against LocalStack; sqs-insight remembers the
  messages it has seen, so a person sees messages other consumers took; ElasticMQ's UI shows
  "real-time queue statistics, message sending, and queue details". Their pages don't describe
  their screens further. Worth taking: live counts for every queue at once; remembering what
  was seen.
  [sqs-admin](https://github.com/pacovk/sqs-admin),
  [sqs-insight](https://github.com/kobim/sqs-insight),
  [elasticmq](https://cdn.jsdelivr.net/gh/softwaremill/elasticmq@master/README.md)

Ideas ranked for a person running the emulator locally:

1. Counts on the queue list (available, in flight, delayed), with type and a dead-letter mark,
   refreshed while open: where messages are piling up, at a glance (AWS, ElasticMQ, Azure's
   counts beside each subqueue).
2. A compact message list with a detail panel: ID, sent time, receive count, size, a body
   preview; choosing one shows formatted JSON, message attributes and system attributes apart,
   timestamps as dates (AWS's list and details; the S3 console's object panel).
3. Peek and receive as clearly separate modes, saying that a peek still counts as a receive
   (Azure); peek reads repeatedly until the queue has nothing more available (up to a limit),
   rather than one sample of 10.
4. Dead-letter queues joined up: the queue's page names its DLQ and `maxReceiveCount`; the
   DLQ's page lists its sources; "Redrive" to the source or another queue, with a velocity,
   showing the latest task's progress and a Cancel (AWS); re-send chosen messages (Azure).
5. Send with message attributes, a FIFO group and deduplication ID (generated when empty), and
   repeat or batch send (AWS, JetBrains, Azure).
6. A settings section or page: the queue's attributes in readable form and editable, as AWS's
   Edit groups them (configuration, dead-letter queue, redrive allow policy, access policy,
   encryption, tags), possibly described as data like S3's settings.
7. Consumers and producers: the Lambda triggers reading this queue and the SNS subscriptions
   delivering to it, linking to those consoles (AWS's tabs).
8. Select several messages to delete; copy buttons for URL and ARN; purge confirmed by typing
   (AWS, Azure).

### Probe

**Run 2026-12-19 on 1.0.1296** (`with-emulator.sh 9491`, the script below):

- A receive with `VisibilityTimeout` 0 leaves the messages visible (5 received, 5 still available,
  0 in flight), so Show messages no longer sends `ChangeMessageVisibilityBatch` after it;
  `src/engine/test/calls.test.ts` checks it against the real emulator. One receive returned all
  5 messages; a second returned them again with `ApproximateReceiveCount` 2.
- Queue URLs use the instance's endpoint. Defaults: `MaximumMessageSize` 1048576,
  `SqsManagedSseEnabled` true; timestamps in epoch seconds (attributes) and milliseconds
  (messages).
- `RedrivePolicy` reads back as JSON text with `maxReceiveCount` a number; the message moved to
  the dead-letter queue after its second receive, with `DeadLetterQueueSourceArn` set.
- Message move tasks work: RUNNING then COMPLETED, back to the source by default; a custom
  destination and a velocity are kept; cancel reports CANCELLING; a source that isn't a
  dead-letter queue fails with `InvalidParameterValue`.
- FIFO deduplication (by ID and by content), ordering, and the FIFO errors match AWS.
- Differs from AWS: a deleted queue's name can be used again at once (AWS waits 60 s); the
  delete dialog now says so.

What the probe was written to look for, from the model and AWS's docs:

- The queue URL's host: does it follow the instance's endpoint? The console addresses every
  call by URL, and the engine sends to the instance as is.
- `ReceiveMessage` with `VisibilityTimeout` 0: does 1.0.1296 still hide the messages for the
  queue's default, as 1.0.1046 did? If not, the console's `ChangeMessageVisibilityBatch`
  workaround can go.
- Whether one receive of 10 returns every available message (AWS's short polling samples and
  may return fewer), and whether `WaitTimeSeconds` waits and wakes on a new message.
- `ApproximateReceiveCount`, `SentTimestamp`, `ApproximateFirstReceiveTimestamp` returned and
  counting; the three count attributes following sends, delays, receives and deletes.
- Defaults: `MaximumMessageSize` 1,048,576 (AWS's create form says 1024 KiB),
  `SqsManagedSseEnabled` true, `CreatedTimestamp` and `LastModifiedTimestamp`.
- `ListQueues` paging with `MaxResults` and `NextToken`, and the name prefix.
- FIFO: a send without a deduplication ID to a queue without content-based deduplication
  fails with `InvalidParameterValue`; a repeated deduplication ID isn't delivered twice;
  content-based deduplication drops a repeated body; order and `SequenceNumber`; a
  per-message delay is refused; `FifoQueue=true` without `.fifo` is refused.
- Batches: per-entry `Successful` and `Failed`, and `BatchEntryIdsNotDistinct` for repeated
  IDs.
- Dead-letter queues: a message received more than `maxReceiveCount` times moves to the
  dead-letter queue with `DeadLetterQueueSourceArn`; `ListDeadLetterSourceQueues` lists the
  source; `RedrivePolicy` and `RedriveAllowPolicy` read back as JSON text (and whether
  `maxReceiveCount` comes back as a string or a number).
- Message move tasks: `StartMessageMoveTask` back to the source and to a custom destination,
  `ListMessageMoveTasks` going from `RUNNING` to `COMPLETED` with
  `ApproximateNumberOfMessagesMoved` and `…ToMove`, `CancelMessageMoveTask`, and a task from a
  queue that isn't a dead-letter queue refused. These are the ones most likely to be thin.
- `PurgeQueue` twice within 60 s (AWS: `PurgeQueueInProgress`), which the console's purge
  dialog warns about.
- Errors by name: `QueueAlreadyExists` for a name with other attributes, `QueueDoesNotExist`
  after a delete, `QueueDeletedRecently` when recreating within 60 s, `ReceiptHandleIsInvalid`.
- Tags at create and through `TagQueue` and `UntagQueue`; `AddPermission` and
  `RemovePermission` writing the `Policy` attribute.

The probe script, to run (then run again on a new release):

```sh
#!/usr/bin/env bash
# Probes SQS on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-sqs.sh
set -uo pipefail

sqs() { aws sqs "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
attr() { aws sqs get-queue-attributes --queue-url "$1" --attribute-names "$2" --output json | jq -r ".Attributes.$2"; }

step "CreateQueue with settings and tags; GetQueueUrl; the URL's host"
q="$(aws sqs create-queue --queue-name probe-orders --output json \
  --attributes VisibilityTimeout=45,MessageRetentionPeriod=86400,DelaySeconds=0,ReceiveMessageWaitTimeSeconds=0 \
  --tags env=dev,team=probe | jq -r .QueueUrl)"
echo "$q"
check "URL host is the instance's endpoint ($EMULATOR_ENDPOINT), not a fixed host"
sqs get-queue-url --queue-name probe-orders
sqs create-queue --queue-name probe-orders --attributes VisibilityTimeout=45
check "same name, same attributes: AWS returns the same URL"
sqs create-queue --queue-name probe-orders --attributes VisibilityTimeout=60
check "same name, other attributes: AWS fails with QueueAlreadyExists (QueueNameExists)"

step "GetQueueAttributes All: defaults"
sqs get-queue-attributes --queue-url "$q" --attribute-names All
check "MaximumMessageSize 1048576 (AWS's default since 2025), SqsManagedSseEnabled true,"
check "CreatedTimestamp and LastModifiedTimestamp in epoch seconds, QueueArn"

step "SetQueueAttributes, then read back LastModifiedTimestamp"
sqs set-queue-attributes --queue-url "$q" --attributes VisibilityTimeout=30
attr "$q" VisibilityTimeout
attr "$q" LastModifiedTimestamp

step "ListQueueTags, TagQueue, UntagQueue"
sqs list-queue-tags --queue-url "$q"
sqs tag-queue --queue-url "$q" --tags owner=probe
sqs untag-queue --queue-url "$q" --tag-keys team
sqs list-queue-tags --queue-url "$q"

step "ListQueues: prefix, MaxResults and NextToken"
for i in 1 2 3 4; do sqs create-queue --queue-name "probe-page-$i" >/dev/null; done
sqs list-queues --queue-name-prefix probe-
page="$(aws sqs list-queues --queue-name-prefix probe-page --max-results 2 --no-paginate --output json)"
echo "$page" | jq '{QueueUrls, NextToken}'
token="$(echo "$page" | jq -r '.NextToken // empty')"
if [ -n "$token" ]; then
  aws sqs list-queues --queue-name-prefix probe-page --max-results 2 --next-token "$token" \
    --no-paginate --output json | jq '{QueueUrls, NextToken}'
else
  check "no NextToken at MaxResults 2 of 4"
fi

step "SendMessage with message attributes and a delay; counts"
sqs send-message --queue-url "$q" --message-body '{"order": 1, "status": "paid"}' \
  --message-attributes '{"source":{"DataType":"String","StringValue":"probe"},"n":{"DataType":"Number","StringValue":"7"}}'
check "MD5OfMessageBody and MD5OfMessageAttributes present (the CLI checks them)"
sqs send-message --queue-url "$q" --message-body '{"order": 2}' --delay-seconds 5
sqs get-queue-attributes --queue-url "$q" --attribute-names ApproximateNumberOfMessages \
  ApproximateNumberOfMessagesNotVisible ApproximateNumberOfMessagesDelayed
check "1 available, 0 in flight, 1 delayed; after 6 s, 2 available"
sleep 6
attr "$q" ApproximateNumberOfMessages

step "SendMessageBatch: 3 good entries and one with a duplicate Id"
sqs send-message-batch --queue-url "$q" --entries \
  'Id=a,MessageBody=batch-a' 'Id=b,MessageBody=batch-b' 'Id=c,MessageBody=batch-c'
sqs send-message-batch --queue-url "$q" --entries 'Id=x,MessageBody=1' 'Id=x,MessageBody=2'
check "duplicate Ids: AWS fails the call with BatchEntryIdsNotDistinct"
attr "$q" ApproximateNumberOfMessages

step "ReceiveMessage with VisibilityTimeout 0 (the console's 'Show messages')"
sqs receive-message --queue-url "$q" --max-number-of-messages 10 --visibility-timeout 0 \
  --message-attribute-names All --message-system-attribute-names All \
  --query 'Messages[].{Body:Body,Attrs:Attributes,MsgAttrs:MessageAttributes}'
sqs get-queue-attributes --queue-url "$q" --attribute-names ApproximateNumberOfMessages \
  ApproximateNumberOfMessagesNotVisible
check "AWS: all 5 still available, 0 in flight (1.0.1046 hid them for the queue's default)"
check "ApproximateReceiveCount 1, SentTimestamp and ApproximateFirstReceiveTimestamp in ms"
check "does one receive return all 5 (short polling on AWS may return fewer)?"

step "ReceiveMessage again: ApproximateReceiveCount increments"
sqs receive-message --queue-url "$q" --max-number-of-messages 10 --visibility-timeout 0 \
  --message-system-attribute-names ApproximateReceiveCount \
  --query 'Messages[].[Body,Attributes.ApproximateReceiveCount]'

step "Receive as a consumer (VisibilityTimeout 20), ChangeMessageVisibility, DeleteMessage"
out="$(aws sqs receive-message --queue-url "$q" --max-number-of-messages 2 --visibility-timeout 20 --output json)"
echo "$out" | jq '[.Messages[].Body]'
h1="$(echo "$out" | jq -r '.Messages[0].ReceiptHandle')"
h2="$(echo "$out" | jq -r '.Messages[1].ReceiptHandle')"
attr "$q" ApproximateNumberOfMessagesNotVisible
check "2 in flight"
sqs change-message-visibility --queue-url "$q" --receipt-handle "$h2" --visibility-timeout 0
attr "$q" ApproximateNumberOfMessagesNotVisible
check "1 in flight after setting one back to 0"
sqs delete-message --queue-url "$q" --receipt-handle "$h1"
sqs delete-message --queue-url "$q" --receipt-handle "$h1"
check "deleting the same receipt twice: AWS succeeds (or ReceiptHandleIsInvalid once expired)"
sqs delete-message --queue-url "$q" --receipt-handle not-a-handle
check "a malformed handle: AWS fails with ReceiptHandleIsInvalid"

step "Long polling: WaitTimeSeconds 3 on an empty queue returns after about 3 s"
e="$(aws sqs create-queue --queue-name probe-empty --output json | jq -r .QueueUrl)"
start=$(date +%s)
sqs receive-message --queue-url "$e" --wait-time-seconds 3
echo "waited $(($(date +%s) - start)) s"
check "about 3 s, and no Messages member"
(sleep 1; aws sqs send-message --queue-url "$e" --message-body late >/dev/null) &
sqs receive-message --queue-url "$e" --wait-time-seconds 5 --query 'Messages[].Body'
wait
check "a message sent during the wait arrives before the 5 s are up"

step "DeleteMessageBatch and ChangeMessageVisibilityBatch, with one bad handle"
out="$(aws sqs receive-message --queue-url "$q" --max-number-of-messages 2 --visibility-timeout 30 --output json)"
entries="$(echo "$out" | jq -c '[.Messages[] | {Id: .MessageId, ReceiptHandle}] + [{Id: "bad", ReceiptHandle: "nope"}]')"
sqs change-message-visibility-batch --queue-url "$q" \
  --entries "$(echo "$entries" | jq -c 'map(. + {VisibilityTimeout: 60})')"
sqs delete-message-batch --queue-url "$q" --entries "$entries"
check "Successful lists two, Failed lists 'bad' (ReceiptHandleIsInvalid), the call succeeds"

step "FIFO: create without content-based deduplication, send without a deduplication ID"
f="$(aws sqs create-queue --queue-name probe.fifo --attributes FifoQueue=true --output json | jq -r .QueueUrl)"
sqs send-message --queue-url "$f" --message-body one --message-group-id g1
check "AWS fails with InvalidParameterValue: no MessageDeduplicationId, no ContentBasedDeduplication"
sqs send-message --queue-url "$f" --message-body one --message-group-id g1 --message-deduplication-id d1
sqs send-message --queue-url "$f" --message-body one-again --message-group-id g1 --message-deduplication-id d1
check "same deduplication ID within 5 minutes: accepted, but not delivered twice"
sqs send-message --queue-url "$f" --message-body two --message-group-id g1 --message-deduplication-id d2
sqs send-message --queue-url "$f" --message-body x --message-group-id g1 --message-deduplication-id d3 --delay-seconds 5
check "a per-message delay on FIFO: AWS fails with InvalidParameterValue"
sqs create-queue --queue-name not-fifo-name --attributes FifoQueue=true
check "FifoQueue=true without .fifo: AWS fails with InvalidParameterValue"
sqs receive-message --queue-url "$f" --max-number-of-messages 10 --visibility-timeout 0 \
  --message-system-attribute-names All --query 'Messages[].[Body,Attributes.SequenceNumber,Attributes.MessageGroupId]'
check "in order: one, two; SequenceNumber present; one-again absent"

step "FIFO with content-based deduplication"
fc="$(aws sqs create-queue --queue-name probe-cbd.fifo --output json \
  --attributes FifoQueue=true,ContentBasedDeduplication=true | jq -r .QueueUrl)"
sqs send-message --queue-url "$fc" --message-body same --message-group-id g
sqs send-message --queue-url "$fc" --message-body same --message-group-id g
attr "$fc" ApproximateNumberOfMessages
check "1: the second send is deduplicated by its body"

step "Dead-letter queue: RedrivePolicy with maxReceiveCount 2"
d="$(aws sqs create-queue --queue-name probe-dlq --output json | jq -r .QueueUrl)"
darn="$(attr "$d" QueueArn)"
s="$(aws sqs create-queue --queue-name probe-src --output json \
  --attributes "{\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"$darn\\\",\\\"maxReceiveCount\\\":\\\"2\\\"}\"}" |
  jq -r .QueueUrl)"
sarn="$(attr "$s" QueueArn)"
attr "$s" RedrivePolicy
check "RedrivePolicy reads back as JSON text; maxReceiveCount may come back as a number"
sqs send-message --queue-url "$s" --message-body poison
for i in 1 2 3; do
  sqs receive-message --queue-url "$s" --visibility-timeout 0 \
    --message-system-attribute-names ApproximateReceiveCount \
    --query 'Messages[].[Body,Attributes.ApproximateReceiveCount]'
done
echo "source: $(attr "$s" ApproximateNumberOfMessages), dead-letter: $(attr "$d" ApproximateNumberOfMessages)"
check "after more than 2 receives the message moves to the DLQ (AWS moves it on the 3rd receive)"
sqs receive-message --queue-url "$d" --visibility-timeout 0 --message-system-attribute-names All \
  --query 'Messages[].[Body,Attributes.DeadLetterQueueSourceArn,Attributes.ApproximateReceiveCount]'
check "DeadLetterQueueSourceArn is the source's ARN"

step "ListDeadLetterSourceQueues"
sqs list-dead-letter-source-queues --queue-url "$d"
check "lists probe-src"

step "RedriveAllowPolicy on the dead-letter queue"
sqs set-queue-attributes --queue-url "$d" --attributes \
  "{\"RedriveAllowPolicy\":\"{\\\"redrivePermission\\\":\\\"byQueue\\\",\\\"sourceQueueArns\\\":[\\\"$sarn\\\"]}\"}"
attr "$d" RedriveAllowPolicy

step "StartMessageMoveTask from the DLQ back to its source; ListMessageMoveTasks"
task="$(aws sqs start-message-move-task --source-arn "$darn" --output json | jq -r .TaskHandle)"
echo "task: $task"
for i in 1 2 3; do
  sqs list-message-move-tasks --source-arn "$darn"
  sleep 1
done
check "Status RUNNING then COMPLETED; ApproximateNumberOfMessagesMoved 1,"
check "ApproximateNumberOfMessagesToMove, DestinationArn absent (back to source)"
echo "source: $(attr "$s" ApproximateNumberOfMessages), dead-letter: $(attr "$d" ApproximateNumberOfMessages)"
check "the message is back in probe-src"

step "StartMessageMoveTask to a custom destination, with a velocity, then cancel"
for i in $(seq 1 5); do sqs send-message --queue-url "$d" --message-body "dlq-$i" >/dev/null; done
task="$(aws sqs start-message-move-task --source-arn "$darn" --destination-arn "$(attr "$e" QueueArn)" \
  --max-number-of-messages-per-second 1 --output json | jq -r .TaskHandle)"
sqs cancel-message-move-task --task-handle "$task"
sqs list-message-move-tasks --source-arn "$darn"
check "Status CANCELLING or CANCELLED; ApproximateNumberOfMessagesMoved below 5"
sqs start-message-move-task --source-arn "$sarn"
check "from a queue that isn't a DLQ: AWS fails (InvalidParameterValue or similar)"

step "AddPermission and RemovePermission write the Policy attribute"
sqs add-permission --queue-url "$q" --label probe-send --aws-account-ids 000000000000 --actions SendMessage
attr "$q" Policy
sqs remove-permission --queue-url "$q" --label probe-send
attr "$q" Policy

step "PurgeQueue twice within 60 s"
sqs purge-queue --queue-url "$q"
sqs purge-queue --queue-url "$q"
check "AWS: the second fails with PurgeQueueInProgress"
attr "$q" ApproximateNumberOfMessages

step "DeleteQueue, then use it and recreate it at once"
sqs delete-queue --queue-url "$q"
sqs get-queue-url --queue-name probe-orders
check "AWS: QueueDoesNotExist (AWS.SimpleQueueService.NonExistentQueue)"
sqs create-queue --queue-name probe-orders
check "AWS: QueueDeletedRecently for 60 s after a delete"

step "Clean up"
for u in $(aws sqs list-queues --queue-name-prefix probe --output json | jq -r '.QueueUrls[]?'); do
  sqs delete-queue --queue-url "$u" >/dev/null
done
sqs list-queues
```

## Plan

Every behavior below that rests on the emulator waits on the probe, which hasn't run (this
session couldn't download the release). Each such point names the probe check it waits on.

### Operations

Every SQS operation is a plain JSON call, so every call goes through `sdkCall` (typed, from the
renderer). Nothing is marked **engine**: no SQS operation streams, and none takes a path.

Queue is the queue's page (`/sqs/$queue`).

**Core**

| Operation | Page | For |
| --- | --- | --- |
| ListQueues | Queues | already there (every page); a name filter |
| GetQueueUrl | Queue | already there (the page opens a queue by name) |
| GetQueueAttributes | Queues, Queue | already there on Queue; counts on Queues; settings |
| CreateQueue | Queues | already there (name, FIFO); now settings, a dead-letter queue, tags |
| DeleteQueue | Queues, Queue | already there on Queues; also from Queue |
| PurgeQueue | Queue, Queues | already there on Queue; also per row on Queues |
| SendMessage | Queue | already there; now attributes, a deduplication ID, Send again, Move |
| ReceiveMessage | Queue | already there (show, receive); now past 10, and a long poll |
| DeleteMessage | Queue | already there; also from the message's panel |

**Common**

| Operation | Page | For |
| --- | --- | --- |
| SetQueueAttributes | Queue | settings, `RedrivePolicy`, `RedriveAllowPolicy`, `Policy`, SSE |
| SendMessageBatch | Queue | send copies of one message (10 a call; per-entry failures shown) |
| DeleteMessageBatch | Queue | delete the chosen messages |
| ChangeMessageVisibility | Queue (message's panel) | make a received message visible again |
| ChangeMessageVisibilityBatch | Queue | already there: makes shown messages visible again |
| ListDeadLetterSourceQueues | Queue | a dead-letter queue's sources, linked |
| StartMessageMoveTask | Queue | redrive a dead-letter queue to its sources or another queue |
| ListMessageMoveTasks | Queue | the latest redrive's status and counts |
| CancelMessageMoveTask | Queue | cancel a running redrive |
| ListQueueTags, TagQueue, UntagQueue | Queue | tags |
| Lambda's ListEventSourceMappings | Queue | functions reading the queue (`EventSourceArn`) |
| SNS's ListSubscriptions | Queue | topics delivering to it (protocol `sqs`, endpoint its ARN) |

The two calls to other services use the `Lambda` and `SNS` namespaces, which exist. A call
that fails there (the service missing from the catalog, say) leaves its list empty with a note,
and never fails the page.

**Left out**, reachable from the generic console and the catalog (ontology rule 12):

- `AddPermission`, `RemovePermission`: rare; AWS recommends policies, and the access policy is
  edited as JSON.
- KMS settings (`KmsMasterKeyId`, `KmsDataKeyReusePeriodSeconds`) and high-throughput FIFO
  (`DeduplicationScope`, `FifoThroughputLimit`): shown in Settings, not edited; they mean
  little on a local instance.
- EventBridge rules targeting the queue (`ListRuleNamesByTarget`): it asks one event bus at a
  time; a later iteration can add it beside Lambda and SNS.
- Nothing is left out for being not implemented: all 23 operations are implemented.

### Workflows

- See what's in a queue: "Show messages" reads the messages without taking them, as a compact
  list (ID, sent, receive count, size, body start); choosing one shows its body (JSON formatted),
  message attributes and system attributes apart, timestamps as dates (ReceiveMessage,
  ChangeMessageVisibilityBatch), on the queue's page. Reading past 10 has to hide each batch
  for a few seconds, since a receive with a visibility timeout of 0 returns the same messages
  again, then make them visible (waits on the probe's "VisibilityTimeout 0" and "does one
  receive return all 5" checks). Each read counts as a receive, so on a queue with a dead-letter
  queue it can move messages there; the page says so (an open question below).
- Watch a flow: the Queues page shows every queue's available, in-flight and delayed counts, its
  type, and which queues are dead-letter queues or have one, polled every 5 s while open
  (GetQueueAttributes per queue; the dead-letter marks come from the same attributes'
  `RedrivePolicy`, with no extra call), on Queues.
- Trigger a flow: Send message with a body, message attributes (String, Number or Binary), a
  delay, or on FIFO a group and a deduplication ID (generated when left empty on a queue without
  content-based deduplication, and the dialog says so), and "Send copies" for several
  (SendMessage, SendMessageBatch), then the counts drain, polled every 5 s, on the queue's page.
  Waits on the probe's FIFO checks.
- Debug failures: on a dead-letter queue, show its messages with `DeadLetterQueueSourceArn` and
  receive count, list its sources (ListDeadLetterSourceQueues), then "Redrive" to the sources or
  another queue of the same type, with a velocity (StartMessageMoveTask); the latest task's
  status and counts poll every 2 s while `RUNNING` or `CANCELLING` (ListMessageMoveTasks), with
  Cancel (CancelMessageMoveTask), on the queue's page. Redrive moves messages, so it confirms in
  its dialog. Waits on the probe's message-move-task checks, which are the likeliest to be thin.
- Check what a stack configured: Settings grouped as AWS's Edit groups them (configuration,
  FIFO, dead-letter queue and `maxReceiveCount`, redrive allow policy, access policy as
  formatted JSON, encryption), plus ARN, created and modified times, tags, the Lambda functions
  reading the queue and the SNS topics delivering to it (GetQueueAttributes, ListQueueTags,
  ListEventSourceMappings, ListSubscriptions), on the queue's page.
- Change settings: Edit opens the same groups as a form; Save sends only what changed
  (SetQueueAttributes, TagQueue, UntagQueue), on the queue's page.
- Reset state: Purge (**destructive**, confirmed; the dialog warns a second purge within 60 s
  fails, waiting on the probe's purge check), delete chosen messages (DeleteMessageBatch,
  **destructive**, confirmed), delete the queue (**destructive**, confirmed; the dialog warns a
  queue of the same name can't be made for 60 s, waiting on the probe), on the queue's page or
  Queues.
- Act as a consumer by hand: "Receive as a consumer" with a visibility timeout and an optional
  wait (long poll, up to 20 s; waits on the probe's long-polling check), then Delete, or "Make
  visible" (ChangeMessageVisibility to 0), on the queue's page.
- Move or re-send a message: "Send again" sends its body and attributes to this or another
  queue (SendMessage); "Move" does the same and then deletes the original (DeleteMessage,
  **destructive**, confirmed), on the message's panel.
- Hand a queue on: copy its URL or ARN (the existing copy button), on Queues and the queue's
  page. Waits on the probe's URL-host check (whether the URL follows the instance's endpoint).
- Create a queue to test against: type, name, configuration, content-based deduplication on
  FIFO, a dead-letter queue chosen from the list with `maxReceiveCount`, tags (CreateQueue), on
  Queues. Waits on the probe's checks for how `RedrivePolicy` reads back.

### Layouts

Every layout extends the Queues page the same way: a name filter; columns Name (with a FIFO
badge), Available, In flight, Delayed, Dead-letter (the queue's dead-letter queue, or "for N
queues" on one); a copy button for the URL; Purge and Delete per row; a fuller Create queue.
They differ in how a queue's page holds its five jobs: messages, settings, dead-letter queue,
consumers and producers, tags.

**A. Today's pages, extended.** Pages unchanged: Queues (`/sqs`) and the queue's page
(`/sqs/$queue`); the left panel still lists "Queues". The queue's page keeps its header and
counts, then stacks sections: Messages (Show messages, Receive as a consumer, the compact list
with checkboxes and a panel at the side for the chosen message, `?message=` in the URL), then
Dead-letter queue, Settings (read-only, with Edit), Consumers and producers, Tags. Serves
inspect, trigger and consume well, as today; settings and the dead-letter queue sit below the
messages, so a long list pushes them out of sight. Resembles today's SQS page and S3's object
panel. No new component. About 12 new files and 7 changed.

```
SQS > orders-queue
orders-queue  [FIFO]                  [Send message] [Purge] [Edit settings] [Delete queue]
https://…/000000000000/orders-queue [copy]   arn:aws:sqs:…:orders-queue [copy]
Available 4    In flight 0    Delayed 1
Messages  [Show messages] [Receive as a consumer: 30 s, wait 0 s]  [Delete 2 messages]
+------------------------------------------------+ +----------------------------------+
| [ ] ID        Sent      Receives  Size  Body   | | 7f3c…               [x]          |
| [x] 7f3c…     10:02:11  1         54 B  {"or…  | | {                                |
| [x] 91ab…     10:02:13  1         51 B  {"or…  | |   "order": 42,                   |
| [ ] c0d2…     10:03:40  3         12 B  retry  | |   "status": "paid"               |
+------------------------------------------------+ | }                                |
                                                   | source = checkout (String)       |
Dead-letter queue: orders-dlq, after 3 receives    | Sent 2026-12-18 10:02:11         |
Settings                              [Edit]       | [Send again] [Move] [Delete]     |
Consumers and producers                            +----------------------------------+
Tags
```

**B. A queue with tabs, as AWS's console (recommended).** Pages unchanged: Queues (`/sqs`) and
the queue's page (`/sqs/$queue`); the left panel still lists "Queues". The header and counts
stay above tabs: Messages (the default: send, show, receive, the list and the message's panel),
Settings (read-only groups, Edit), Dead-letter queue (its dead-letter queue and
`maxReceiveCount`; on a dead-letter queue, its sources, Redrive and the latest task),
Consumers and producers, Tags. The tab is in the URL (`?tab=settings`), so a reload or a link
keeps it. Serves every workflow on the queue's page with no long scroll; checking settings
while watching messages is a tab switch, though the counts above the tabs stay live. Resembles
RDS's database page, Lambda's function page and CloudFormation's stack page, which use tabs.
The smoke test's steps ("Show messages", "Received messages") keep working, since Messages is
the default tab. No new component (tabs exist). About 13 new files and 7 changed.

```
SQS > orders-dlq
orders-dlq                     [Send message] [Purge] [Edit settings] [Delete queue]
https://…/000000000000/orders-dlq [copy]   arn:aws:sqs:…:orders-dlq [copy]
Available 7    In flight 0    Delayed 0
Messages | Settings | Dead-letter queue | Consumers and producers | Tags
+--------------------------------------------------------------------------------------+
| Dead-letter queue for: orders-queue, payments-queue                       [Redrive]  |
|                                                                                      |
| Latest redrive: RUNNING, to source queues, started 10:14:02                [Cancel]  |
| Moved 3 of 7                                                                         |
+--------------------------------------------------------------------------------------+
```

**C. Several top-level pages, as IAM.** The left panel lists Queues (`/sqs/queues`), Messages
(`/sqs/messages`) and Dead-letter queues (`/sqs/dead-letter`). The queue's page moves to
`/sqs/queues/$queue` (settings, consumers and producers, tags). Messages is a workbench: pick a
queue (or two: send to one, read another), send, show and receive. Dead-letter queues lists
every dead-letter queue of the instance with its sources, counts and latest task, and Redrive.
`/sqs` and `/sqs/$queue` must move, because a page counts as current for every route under its
path: the links from CloudFormation, SNS, Lambda and EventBridge to `/sqs/$queue` change, and so
do the smoke test's SQS steps. Serves watching a flow and debugging failures across queues
best; one queue's whole picture is split over three pages. Resembles IAM, WAF and CloudTrail.
No new component. About 15 new files and 11 changed.

```
SQS > Dead-letter queues
+--------------------------------------------------------------------------------------+
| Dead-letter queue   Messages   Sources                          Latest redrive       |
| orders-dlq          7          orders-queue, payments-queue     RUNNING 3 of 7       |
| emails-dlq          0          emails-queue                     COMPLETED 12         |
|                                                          [Redrive] [Show messages]   |
+--------------------------------------------------------------------------------------+
```

**D. Queues beside the chosen queue.** One page, `/sqs`: the queue list on the left, with live
counts and each dead-letter queue nested under its sources; the chosen queue on the right
(`?queue=` in the URL): its counts, messages and send, with Settings, Dead-letter queue,
Consumers and producers and Tags as tabs in that pane. `/sqs/$queue` redirects to
`/sqs?queue=…`, so the other consoles' links keep working. Serves watching a flow while reading
messages best (the counts drain beside the list); cramped in a narrow window, where the
message's details move into a dialog. Resembles S3's objects page with its panel, one level up.
No new component. A rewrite of both pages: about 13 new files and 8 changed.

```
+------------------------------+-------------------------------------------------------+
| Filter: orders               | orders-queue        [Send] [Purge] [Edit] [Delete]    |
| Queue        Avail  Flight   | Available 4   In flight 0   Delayed 1                 |
| > orders-q   4      0        | Messages | Settings | Dead-letter | Consumers | Tags  |
|   orders-dlq 7      0        | [Show messages] [Receive as a consumer]               |
| payments-q   0      2        | 7f3c…  10:02:11  1  {"order": 42, "status": …         |
| emails-q     0      0        | 91ab…  10:02:13  1  {"order": 43, "status": …         |
+------------------------------+-------------------------------------------------------+
```

Recommended: **B**. The queue's page has five separate jobs, and tabs keep each one a click
away without a long scroll, as AWS's console and three AWS Emulator UI consoles already do, while every
route, every link from other consoles and every smoke step stays as it is; the Queues page's
counts cover watching a flow without C's or D's moves.

### Needs permission

- No new `@aws-sdk/client-*` package: `@aws-sdk/client-sqs` (3.1184.0) is already an engine dev
  dependency, and the `SQS` namespace is in `src/engine/src/sdk.ts`. The calls to Lambda and SNS
  use namespaces that exist too.
- No new dependency, npm or otherwise.
- No new shadcn component: tabs, table, checkbox, dialog, alert dialog, switch, select and
  textarea exist; the message's panel is a plain `aside`, as S3's object panel is.
- No new protocol method: every operation goes through `sdkCall`. A long poll holds its call
  for up to 20 s; the engine's clients set only a connection timeout, so it isn't cut short.
- No new ontology term or rule: queue, message, message attribute, visibility timeout, receive
  count, dead-letter queue, redrive and message move task are AWS's words; "Show messages" and
  "Receive as a consumer" are today's copy. Azure's "peek" is not used.
- Build may move S3's `pairs-editor.tsx` to `src/components/` for tags, a move with no change.

### Decision

2026-12-18: Andrew approved the research. Layout: not chosen yet; waiting on Andrew.

2026-12-18: Andrew chose the recommended layouts for this console and four others ("Build with
those", 18:23 UTC). Layout: **B**, a queue's page with tabs. The smaller open questions were
settled with the safer choice, as the session that started the build told him it would:

- The Queues page polls its queues' counts (one GetQueueAttributes per queue every 5 s) only
  while it lists 50 queues or fewer; above that, counts load when the person asks (Load counts,
  then Refresh counts). A filter that brings the list to 50 or fewer polls again.
- "Show messages" reads at most 10 messages per press, as one ReceiveMessage does. On a queue
  with a dead-letter queue the Messages tab warns that each read counts as a receive and can
  move messages to the dead-letter queue (it names the queue and `maxReceiveCount`).
- On a FIFO queue without content-based deduplication, a deduplication ID left empty is
  generated: the send dialog shows the ID it will use, and the result's toast shows the one
  sent. With content-based deduplication the field stays optional and nothing is generated.
- Build doesn't wait for the probe. The probe in the Research section stays a check to run
  before merging; where it differs, the next iteration adjusts.

No new package, component, protocol method or ontology term.

## Build

2026-12-18, layout B. Files under `src/frontend/`:

- Added: `src/api/sqs/send.ts` (message attributes, deduplication IDs, copies in batches of 10,
  batch failures), `src/api/sqs/settings.ts` (the settings form, its checks, the attributes
  CreateQueue and SetQueueAttributes take, only what changed, tag changes);
  `src/features/sqs/`: `queue-tabs.ts` (the tabs and `?tab=`), `queue-list.ts` (the filter, the
  50-queue poll limit, dead-letter sources from the attributes the list has), `labels.ts`
  (durations and sizes), `messages-tab.tsx` (Show messages, Receive as a consumer with a wait,
  the compact list with checkboxes, Delete chosen), `message-panel.tsx` (body as indented JSON,
  message attributes and details apart, Make visible, Delete), `resend-dialog.tsx` (Send again to
  this or another queue, Move), `attribute-rows.tsx`, `settings-tab.tsx` (read-only groups),
  `settings-fields.tsx` (shared by Create queue and Edit settings), `edit-settings-dialog.tsx`,
  `dead-letter-tab.tsx` (its dead-letter queue, its sources, the latest redrive with Cancel),
  `redrive-dialog.tsx` (to the sources or one queue, with a velocity), `consumers-tab.tsx`
  (Lambda's event source mappings on the queue, SNS's sqs subscriptions to it), `tags-tab.tsx`;
  `test/sqs-console.test.ts` (28 tests).
- Changed: `src/api/sqs/client.ts` (every call of the plan, Lambda's ListEventSourceMappings and
  SNS's ListSubscriptions included), `src/api/sqs/map.ts` (new mappers beside the old ones, which
  `test/sqs-map.test.ts` still tests unchanged), `src/api/sqs/queries.ts`;
  `src/features/sqs/queue-page.tsx` (header with copy buttons, Purge, Edit settings, Delete
  queue; counts; the five tabs), `queues-page.tsx` (filter, FIFO badge, counts, dead-letter
  column, copy, Purge and Delete per row), `create-queue-dialog.tsx` (settings, a dead-letter
  queue, tags), `send-message-dialog.tsx` (attributes, deduplication ID, copies).
- Shared files, left to the session that commits (exact edits in `/tmp/sqs/shared-edits.md`):
  `src/frontend/src/router.tsx` (`validateSearch: queueSearch` on `/sqs/$queue`) and
  `src/desktop/test/smoke.mjs`. `features/service-views.ts` needs no change: the left panel
  still lists Queues only.
- Smoke step (replacing the SQS one): create `smoke-queue`, send a message with a message
  attribute, Show messages (still available, counts 1 and 0), open it in the panel and see the
  attribute, delete it (`8-sqs`); create `smoke-dlq`, set it as `smoke-queue`'s dead-letter queue
  through Edit settings, see it on Settings (`8-sqs-settings`) and the warning on Messages, add a
  tag, follow the dead-letter link and see `smoke-queue` among its sources with Redrive
  (`8-sqs-dead-letter`), and on Queues see `smoke-dlq` marked "for smoke-queue"
  (`8-sqs-queues`). `smoke-queue` is still created before any other queue, as CloudTrail's step
  expects, and keeps the default 10 receives, so the later steps' shows don't move messages.

Checks: none ran in this session (no node_modules, and the Nix dev shell can't download the
emulator), except `node --test` on the UI's unit tests, which passes (445 tests, 28 of them
new); nothing was type-checked, linted or formatted. To run on Andrew's machine: just verify,
just smoke-desktop 9483 and its screenshots, just check, and the probe in the Research section.

Left for the next iteration:

- ~~Run the probe, then adjust: drop the `ChangeMessageVisibilityBatch` after Show messages if
  1.0.1296 honours a visibility timeout of 0; check message move tasks (the likeliest to be
  thin), how `RedrivePolicy` reads back, the URL's host, and `MaximumMessageSize`'s default.~~
  Done in iteration 2.
- Show messages past 10 (hide each batch briefly, then make all visible), if the probe shows
  it's safe; today it reads one batch.
- Create queue doesn't offer the access policy, redrive allow policy or encryption; Edit settings
  has both policies; encryption, KMS and high-throughput FIFO are shown, not edited (as planned).
- EventBridge rules sending to the queue (`ListRuleNamesByTarget`, one bus at a time).
- ~~Tags reuse S3's `PairsEditor` and `pairsProblem` from `features/s3/`: move them to
  `src/components/` in a change of their own (the plan's "may move").~~ Done: they're in
  `src/components/` now.
- The Settings tab has no Edit button of its own; the header's Edit settings serves it.

## Iterations

- 2026-12-19: iteration 2: ran the probe; Show messages drops its visibility workaround (1.0.1296 honours 0), and the delete dialog says the name is free at once. Claude's call (review delegated).
