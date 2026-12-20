# Kinesis console (`kinesis`)

Status: done (iteration 1)
Release: 1.0.1296 · Category: Analytics · Custom console: Data streams (`/kinesis/streams`) and a
stream's page (`/kinesis/streams/$stream`: Data viewer, Shards, Consumers, Configuration)

## Research

### Model

57 operations, all 57 implemented (JSON 1.1, API 2013-12-02). The model binds no model
resources; streams are addressed by name or ARN, consumers by ARN. `SubscribeToShard` is an
event stream, which calls refuse (enhanced fan-out reads aren't possible from the app).

The nouns that matter for a console:

- Stream: `CreateStream` (on demand, or provisioned with a shard count), `DescribeStreamSummary`,
  `ListStreams` (paged; `StreamSummaries`), `DeleteStream` (`EnforceConsumerDeletion`)
- Record: `PutRecord`, `PutRecords` (up to 500), `GetShardIterator` (TRIM_HORIZON, LATEST,
  AT_TIMESTAMP, AT and AFTER_SEQUENCE_NUMBER), `GetRecords` (up to 10,000; `NextShardIterator`,
  `MillisBehindLatest`, `ChildShards` at a closed shard's end)
- Shard: `ListShards` (paged; with a token it takes no stream name), `UpdateShardCount`,
  `SplitShard`, `MergeShards`
- Settings: `UpdateStreamMode`, retention (`Increase…`, `DecreaseStreamRetentionPeriod`),
  encryption (`StartStreamEncryption`, `StopStreamEncryption`), enhanced monitoring, tags
  (`…TagsToStream`, `ListTagsForStream`, and the newer `…Resource` forms)
- StreamConsumer: enhanced fan-out consumers
- New in the model: channels, queues and dead-letter records (Kinesis' newer features); rare here

Resource types: `AWS::Kinesis::Stream`, `StreamConsumer`, `ResourcePolicy` and `Channel`, all
created.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-19):
GitHub code search counts (`"<Op>Command" kinesis language:TypeScript`), AWS's SDK code
examples, and what the CDK's constructs create.

| Operation | Hits | Operation | Hits |
| --- | --- | --- | --- |
| PutRecord | 267 | DeleteStream | 125 |
| CreateStream | 170 | ListShards | 102 |
| PutRecords | 169 | RegisterStreamConsumer | 70 |
| DescribeStream | 135 | IncreaseStreamRetentionPeriod | 69 |
| ListStreams | 131 | ListStreamConsumers | 58 |
| GetShardIterator | 128 | StartStreamEncryption | 56 |
| GetRecords | 126 | UpdateShardCount | 52 |
| DescribeStreamSummary | 124 | SplitShard, MergeShards | 45, 44 |
| | | SubscribeToShard, UpdateStreamMode | 38, 35 |

- **AWS's SDK examples**
  ([code library](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_kinesis_code_examples.html)):
  PutRecords with a partition key; Lambda functions triggered by a stream, decoding
  `record.kinesis.data` from base64, and reporting batch item failures.
- **The CDK** ([aws_kinesis](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_kinesis-readme.html)):
  `Stream` is provisioned with 1 shard by default (the AWS console defaults to on demand), keeps
  records 24 hours, is encrypted with `alias/aws/kinesis` where the Region allows, and is
  retained on removal. `StreamConsumer` and `ResourcePolicy`. Lambda's `KinesisEventSource`
  makes an event source mapping (batch size, starting position, bisect on error, failure
  destination). No custom resource.

Tiers:

- **Core:** PutRecord(s), GetShardIterator and GetRecords, ListStreams, DescribeStreamSummary,
  CreateStream, DeleteStream, ListShards
- **Common:** UpdateShardCount, retention, encryption, UpdateStreamMode, tags, consumers (and
  Lambda's event source mappings on the stream)
- **Rare or production-only:** SplitShard and MergeShards by hand, enhanced monitoring, resource
  policies, warm throughput, account settings, channels, queues, dead-letter records, limits

### Use cases

Most frequent first, for a person running the emulator locally:

1. See what their code or a stack's producers put on a stream: every shard, decoded.
2. Put test records (a JSON event, many of them, across shards) to drive a consumer.
3. Watch records arrive while something runs.
4. Check what reads the stream: the Lambda function and its event source mapping.
5. Check a stack's settings: mode, shards, retention, encryption.
6. Reshard to test a consumer's handling of closed shards.

### How AWS presents it

From the Kinesis Data Streams developer guide (research agent, 2026-12-19:
[data viewer](https://docs.aws.amazon.com/streams/latest/dev/data-viewer.html),
[create](https://docs.aws.amazon.com/streams/latest/dev/how-do-i-create-a-stream.html),
[update](https://docs.aws.amazon.com/streams/latest/dev/updating-a-stream.html)):

- **Create stream:** a name and a capacity mode (on demand by default, or provisioned with a
  shard count); Creating, then Active.
- **A stream's Configuration:** capacity mode (two switches a day), provisioned shards,
  encryption with `aws/kinesis` or a KMS key, retention, shard-level metrics.
- **Data viewer:** pick **one shard** and a starting position (at or after a sequence number, at
  a timestamp, trim horizon, latest), then Get records; 50 at a time with Next; a record opens
  as raw or JSON. Each click is a GetRecords.
- List columns and the Monitoring, Enhanced fan-out and Applications tabs are unverified.

### How others present it

- **kinesis-tailr** ([repo](https://github.com/grumlimited/kinesis-tailr)): tails every shard
  at once, a time window, payloads that aren't UTF-8 as base64. Worth taking: every shard merged
  by time.
- **Versent kinesis-tail** ([repo](https://github.com/Versent/kinesis-tail)): decompresses the
  gzipped batches CloudWatch Logs subscriptions send. Worth taking: gzip shown decompressed.
- **Redpanda Console**, **Kafbat (Kafka UI)**, **Kafdrop**, **AKHQ**: a message browser with
  filters, a live view, a produce form, automatic decoding with a hex fallback, consumer lag.
- **Azure Event Hubs Data Explorer**
  ([docs](https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-data-explorer)): send
  events with a repeat count, view events from all partitions or one, from oldest, newest or a
  position. Worth taking: all partitions at once, repeat send.
- **Google Cloud Pub/Sub**
  ([docs](https://docs.cloud.google.com/pubsub/docs/publish-receive-messages-console)): publish
  and pull on one page.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **Streams** are ACTIVE at once (AWS: CREATING for a while); on demand starts with 4 shards, as
  AWS. A second CreateStream of the name is `ResourceInUseException`. ListStreams gives
  `StreamSummaries` with mode and creation time.
- **Records** go where AWS would put them: by partition key's hash, or `ExplicitHashKey` (the
  top of the range went to the second shard). PutRecords reports each record's shard; a gzipped
  record goes in as bytes.
- **Reading:** TRIM_HORIZON per shard, LATEST (then only what came after), AT and
  AFTER_SEQUENCE_NUMBER, AT_TIMESTAMP, `Limit` with `NextShardIterator`, `MillisBehindLatest`
  0: all as AWS. An iterator read twice still answers (AWS: until it expires after 5 minutes).
- **Resharding:** UpdateShardCount 2 to 4 is UPDATING for a moment (the probe saw ACTIVE at once;
  the smoke test caught UPDATING), leaving the two
  parents closed and four children open. A closed parent's records are still readable; its last
  read has no `NextShardIterator` and lists `ChildShards`, as AWS does.
- **Settings:** retention up to 48 hours, KMS encryption with `alias/aws/kinesis`, tags by
  stream and by ARN, on-demand switch: all as AWS.
- **Consumers:** RegisterStreamConsumer is CREATING, then ACTIVE. DeleteStream refuses while
  one exists, and goes with `EnforceConsumerDeletion`.
- Lambda's ListEventSourceMappings by the stream's ARN answers (none in the probe).

The probe script, to run again on a new release (it needs `jq`):

```sh
#!/usr/bin/env bash
# Probes Kinesis Data Streams on a throwaway emulator: the core and common
# operations in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-kinesis.sh
set -uo pipefail
k() { aws kinesis "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
wait_active() {
  for _ in $(seq 1 40); do
    s="$(aws kinesis describe-stream-summary --stream-name "$1" --query StreamDescriptionSummary.StreamStatus --output text 2>&1)"
    [ "$s" = ACTIVE ] && { echo "$1: ACTIVE"; return; }
    sleep 0.5
  done
  echo "$1 stayed $s"
}

step "CreateStream: provisioned with 2 shards, and on demand"
k create-stream --stream-name probe-2 --shard-count 2 | jq -c .
k describe-stream-summary --stream-name probe-2 | jq -c '.StreamDescriptionSummary | {StreamStatus, OpenShardCount, StreamModeDetails, RetentionPeriodHours, EncryptionType, ConsumerCount}'
wait_active probe-2
k create-stream --stream-name probe-od --stream-mode-details StreamMode=ON_DEMAND | jq -c .
wait_active probe-od
k describe-stream-summary --stream-name probe-od | jq -c '.StreamDescriptionSummary | {OpenShardCount, StreamModeDetails}'
k create-stream --stream-name probe-2 --shard-count 1 | head -2

step "ListStreams; ListShards; DescribeStream"
k list-streams | jq -c '{StreamNames, n: (.StreamSummaries | length), first: .StreamSummaries[0]}'
k list-shards --stream-name probe-2 | jq -c '[.Shards[] | {ShardId, HashKeyRange, start: .SequenceNumberRange.StartingSequenceNumber}]'
k describe-stream --stream-name probe-2 | jq -c '.StreamDescription | {StreamARN, StreamStatus, shards: (.Shards | length), HasMoreShards}'

step "PutRecord: text, JSON, a partition key; ExplicitHashKey to the second shard"
k put-record --stream-name probe-2 --partition-key user-1 --data "$(printf 'hello' | base64)" | jq -c .
k put-record --stream-name probe-2 --partition-key user-2 --data "$(printf '{"event":"click","n":1}' | base64)" | jq -c .
k put-record --stream-name probe-2 --partition-key x --explicit-hash-key 340282366920938463463374607431768211455 --data "$(printf 'last' | base64)" | jq -c .
step "PutRecords: 5 at once, one with a bad partition key (empty)"
recs="$(jq -nc '[range(0;5)] | map({Data: ("r\(.)" | @base64), PartitionKey: ("k\(.)")})')"
k put-records --stream-name probe-2 --records "$recs" | jq -c '{FailedRecordCount, shards: [.Records[].ShardId]}'
k put-records --stream-name probe-2 --records '[{"Data":"eA==","PartitionKey":""}]' | head -3
step "A gzipped record (as CloudWatch Logs subscriptions send)"
k put-record --stream-name probe-2 --partition-key logs --data "$(printf '{"messageType":"DATA_MESSAGE","logEvents":[{"message":"hi"}]}' | gzip -c | base64 -w0)" | jq -c .

step "GetShardIterator TRIM_HORIZON per shard, GetRecords: data, arrival, sequence, MillisBehindLatest"
for s in shardId-000000000000 shardId-000000000001; do
  it="$(aws kinesis get-shard-iterator --stream-name probe-2 --shard-id "$s" --shard-iterator-type TRIM_HORIZON --query ShardIterator --output text)"
  k get-records --shard-iterator "$it" --limit 100 | jq -c --arg s "$s" '{shard: $s, n: (.Records | length), MillisBehindLatest, next: (.NextShardIterator != null), first: (.Records[0] | {PartitionKey, SequenceNumber, ApproximateArrivalTimestamp, data: (.Data | @base64d | .[0:40])})}'
done
step "LATEST then a put, AT_SEQUENCE_NUMBER, AFTER_SEQUENCE_NUMBER, AT_TIMESTAMP; Limit 1 and the next iterator"
it="$(aws kinesis get-shard-iterator --stream-name probe-2 --shard-id shardId-000000000000 --shard-iterator-type LATEST --query ShardIterator --output text)"
seq="$(aws kinesis put-record --stream-name probe-2 --partition-key user-1 --data "$(printf 'after latest' | base64)" --query SequenceNumber --output text)"
sid="$(aws kinesis put-record --stream-name probe-2 --partition-key user-1 --data "$(printf 'one more' | base64)" --query ShardId --output text)"
k get-records --shard-iterator "$it" | jq -c '[.Records[].Data | @base64d]'
echo "(put went to $sid)"
for t in AT_SEQUENCE_NUMBER AFTER_SEQUENCE_NUMBER; do
  sh="$(aws kinesis list-shards --stream-name probe-2 --output json | jq -r '.Shards[0].ShardId')"
  it2="$(aws kinesis get-shard-iterator --stream-name probe-2 --shard-id "$sid" --shard-iterator-type "$t" --starting-sequence-number "$seq" --query ShardIterator --output text 2>&1)"
  printf '%s: ' "$t"; k get-records --shard-iterator "$it2" | jq -c '[.Records[].Data | @base64d]'
done
it3="$(aws kinesis get-shard-iterator --stream-name probe-2 --shard-id "$sid" --shard-iterator-type AT_TIMESTAMP --timestamp "$(date -u -d '-1 hour' +%s)" --query ShardIterator --output text)"
printf 'AT_TIMESTAMP an hour ago: '; k get-records --shard-iterator "$it3" | jq -c '.Records | length'
it4="$(aws kinesis get-shard-iterator --stream-name probe-2 --shard-id "$sid" --shard-iterator-type TRIM_HORIZON --query ShardIterator --output text)"
page="$(aws kinesis get-records --shard-iterator "$it4" --limit 1 --output json)"
echo "$page" | jq -c '{n: (.Records | length), next: (.NextShardIterator | length)}'
aws kinesis get-records --shard-iterator "$(echo "$page" | jq -r .NextShardIterator)" --limit 1 --output json | jq -c '[.Records[].Data | @base64d]'
step "An iterator used twice still works (AWS: yes, until it expires after 5 minutes)"
aws kinesis get-records --shard-iterator "$it4" --limit 1 --output json | jq -c '.Records | length'

step "Retention, encryption, shard-level metrics, tags"
k increase-stream-retention-period --stream-name probe-2 --retention-period-hours 48 | jq -c .
k start-stream-encryption --stream-name probe-2 --encryption-type KMS --key-id alias/aws/kinesis | jq -c .
sleep 1
k describe-stream-summary --stream-name probe-2 | jq -c '.StreamDescriptionSummary | {StreamStatus, RetentionPeriodHours, EncryptionType, KeyId}'
k add-tags-to-stream --stream-name probe-2 --tags env=probe | jq -c .
k list-tags-for-stream --stream-name probe-2 | jq -c .
arn="$(aws kinesis describe-stream-summary --stream-name probe-2 --query StreamDescriptionSummary.StreamARN --output text)"
k list-tags-for-resource --resource-arn "$arn" | jq -c . 2>&1 | head -2

step "UpdateShardCount 2 -> 4: UPDATING, then 4 open shards and 2 closed parents"
k update-shard-count --stream-name probe-2 --target-shard-count 4 --scaling-type UNIFORM_SCALING | jq -c .
k describe-stream-summary --stream-name probe-2 | jq -c '.StreamDescriptionSummary | {StreamStatus, OpenShardCount}'
wait_active probe-2
k list-shards --stream-name probe-2 | jq -c '[.Shards[] | {ShardId, Parent: .ParentShardId, closed: (.SequenceNumberRange.EndingSequenceNumber != null)}]'
step "Records in a closed parent shard are still readable"
it5="$(aws kinesis get-shard-iterator --stream-name probe-2 --shard-id shardId-000000000000 --shard-iterator-type TRIM_HORIZON --query ShardIterator --output text 2>&1)"
k get-records --shard-iterator "$it5" | jq -c '{n: (.Records | length), next: .NextShardIterator, ChildShards}'

step "Consumers (enhanced fan-out): RegisterStreamConsumer, list, describe"
k register-stream-consumer --stream-arn "$arn" --consumer-name probe-consumer | jq -c '.Consumer | {ConsumerName, ConsumerStatus}'
sleep 1
k list-stream-consumers --stream-arn "$arn" | jq -c '[.Consumers[] | {ConsumerName, ConsumerStatus}]'

step "UpdateStreamMode to ON_DEMAND"
k update-stream-mode --stream-arn "$arn" --stream-mode-details StreamMode=ON_DEMAND | jq -c .
sleep 1
k describe-stream-summary --stream-name probe-2 | jq -c '.StreamDescriptionSummary | {StreamStatus, StreamModeDetails, OpenShardCount}'

step "Lambda event source mapping on a stream (the usual consumer): created, listed by the stream's ARN"
aws iam create-role --role-name probe-l --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
aws lambda list-event-source-mappings --event-source-arn "$arn" --output json 2>&1 | jq -c '.EventSourceMappings | length'

step "DeleteStream: DELETING, then gone; with consumers it needs EnforceConsumerDeletion"
k delete-stream --stream-name probe-2 | head -3
k delete-stream --stream-name probe-2 --enforce-consumer-deletion | jq -c .
k describe-stream-summary --stream-name probe-2 | jq -c '.StreamDescriptionSummary.StreamStatus' 2>&1 | head -2
sleep 2
k describe-stream-summary --stream-name probe-2 | head -3
k list-streams | jq -c .StreamNames
```

## Plan

### Operations

- **Core:** ListStreams (the list), DescribeStreamSummary (the page, polled while changing),
  CreateStream, DeleteStream (with its consumers), ListShards, GetShardIterator and GetRecords
  (Data viewer), PutRecords (Put records).
- **Common:** UpdateShardCount (Shards), UpdateStreamMode, retention, encryption, tags
  (Configuration), ListStreamConsumers and Lambda's ListEventSourceMappings (Consumers).
- **Left out:** SubscribeToShard (an event stream, which calls refuse); SplitShard and
  MergeShards by hand, enhanced monitoring, resource policies, warm throughput, channels,
  queues, dead-letter records (rare locally; the generic console has them); registering
  consumers.

### Workflows

- Read a stream: Data viewer reads every shard from the oldest record (or new ones only, or a
  time), merged in arrival order; Follow reads on every 2 s; the newest 500 are kept.
- A record: open it to see its data decoded (gzip decompressed, JSON indented, binary as
  base64), its partition key, shard and sequence number.
- Put records: a partition key, text, a number of times, one key each or the same; one
  PutRecords.
- Reshard: Shards, Open shards, Update shard count; closed parents show; the viewer follows a
  closed shard into its children.
- What reads it: Consumers lists Lambda's event source mappings (linking to the function) and
  enhanced fan-out consumers.
- Settings: Configuration's mode switch, retention, encryption switch, tags.

### Layouts

A. **Data streams, and a stream's page with tabs, the data viewer first (recommended).** Like
   SQS: the list, then a page whose first tab is what's in it.

   ```
   Kinesis > Data streams > clicks
   clicks [ACTIVE]                                   [Put records] [Delete stream]
   Provisioned · 2 open shards · keeps records 24 hours · not encrypted
   [Data viewer] [Shards] [Consumers] [Configuration]
   Starting position [Oldest record ▾] [Read] [Follow]   3 records from 2 shards, following.
   Arrived            Shard         Partition key  Data
   Dec 19, 4:31 PM    …000000000000 key-1-1        {"event": "click"}
   Dec 19, 4:31 PM    …000000000001 key-1-2        {"event": "click"}
   ┌ Record 4917…  [JSON] ─────────────────────────────────────────┐
   │ { "event": "click" }                                           │
   └────────────────────────────────────────────────────────────────┘
   ```

B. **A data viewer across streams as the main page** (pick a stream, read it), with the
   settings in a dialog. Fast for reading, but shards, consumers and settings have nowhere to
   live.

C. **AWS's layout:** a summary page first, the data viewer a tab reading one shard. Faithful,
   but reading one shard at a time is the awkward part this console exists to fix.

Size of A: 2 plain `.ts` files (records, map) with tests, a reader hook, 7 pages, tabs and
dialogs, the client and hooks. No new shadcn component and no new term.

### Decision

Layout A, Claude's call (delegated, 2026-12-19). No new term or rule. `@aws-sdk/client-kinesis`
was approved by Andrew on 2026-12-19, pinned to 3.1184.0.

## Build

Built 2026-12-19, layout A.

- `src/engine`: `@aws-sdk/client-kinesis` 3.1184.0 as a dev dependency (types only), the
  `Kinesis` namespace in `src/sdk.ts`.
- `api/kinesis/records.ts`: data decoded (gzip through the platform's `DecompressionStream`,
  UTF-8, JSON), records merged by arrival without repeats, a shard's share of the hash key
  space, partition keys for a repeated put. `map.ts`: summaries, consumers, Lambda triggers,
  retention. `reader.ts`: `useStreamReader`, an iterator per shard, closed shards followed into
  their children, polled while following. `client.ts`, `queries.ts`: the calls and hooks.
- `features/kinesis/`: `streams-page.tsx` (with Create stream), `stream-page.tsx`,
  `stream-tabs.ts`, `data-viewer.tsx`, `put-records-dialog.tsx`, `shards-tab.tsx`,
  `consumers-tab.tsx`, `configuration-tab.tsx`. Routes in `router.tsx`, the entry in
  `service-views.ts` (Analytics, `WavesIcon`).
- Tests: `test/kinesis-records.test.ts` (gzip, text, binary, merging, hash shares, summaries,
  triggers, tabs). Smoke: a stream of 2 shards; 3 records put with one key each, followed live
  from both shards, one opened as JSON; resharded to 4; read again through the closed parents.

Left for the next iteration: a filter on the records shown; reading from a sequence number;
registering a consumer; a record's data downloaded as a file.

## Iterations

None yet.
