# CloudTrail console (`cloudtrail`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Management & Governance · Custom console: Event history
(`/cloudtrail/events`, LookupEvents by six of its eight attributes, not ResourceName or
ResourceType, and a time range, following new events, each event in a panel beside the list) and
Trails (`/cloudtrail/trails`, and a page
for each trail: settings, status, CloudWatch Logs, events recorded, log files and tags)

## Research

### Model

60 operations, 58 implemented, in the AWS JSON 1.1 protocol. The model binds no model
resources. Not implemented: `RegisterOrganizationDelegatedAdmin` and
`DeregisterOrganizationDelegatedAdmin`; neither means anything on a local instance, and no
console needs them.

The operations fall into two halves:

- **CloudTrail Lake (36 operations):** event data stores, channels, imports, queries,
  dashboards, federation, and the `ResourcePolicy` operations on them. AWS's model now opens
  each Lake operation's documentation with "CloudTrail Lake will no longer be open to new
  customers starting May 31, 2026". All are implemented, but a person starting today can't use
  Lake on AWS, so a console has little reason to show it.
- **Event history and trails (22 operations, besides the two organization ones):** the part
  a console is for.
  - Event: `LookupEvents` (paginated; one lookup attribute at a time; `StartTime`, `EndTime`,
    `EventCategory` `insight`). Its `LookupAttributeKey` has eight values: `EventId`,
    `EventName`, `ReadOnly`, `Username`, `ResourceType`, `ResourceName`, `EventSource`,
    `AccessKeyId`.
  - Trail: `CreateTrail`, `DescribeTrails`, `ListTrails`, `GetTrail`, `UpdateTrail`,
    `DeleteTrail`, and `GetTrailStatus` (logging, start and stop times, latest delivery, latest
    CloudWatch Logs delivery, latest digest, latest SNS notification, each with its error).
  - Logging: `StartLogging`, `StopLogging`.
  - What a trail records: `Get/PutEventSelectors` (basic or advanced),
    `Get/PutInsightSelectors`, `Get/PutEventConfiguration` (newer; for trails and event data
    stores).
  - Tags: `AddTags`, `ListTags`, `RemoveTags` (on a trail by its ARN).
  - Rare: `ListInsightsData`, `ListInsightsMetricData` (Insights, which takes up to 36 hours on
    AWS), `ListPublicKeys` (log file validation's digest keys).

A trail's settings in `CreateTrail` and `UpdateTrail`: S3 bucket and key prefix, SNS topic,
global service events, multi-region, log file validation, CloudWatch Logs group and role, KMS
key, organization trail, tags (create only) and `RecursiveLogging` (whether CloudTrail records
its own deliveries to S3 and CloudWatch Logs).

Resource types: `AWS::CloudTrail::Trail` and `AWS::CloudTrail::EventDataStore` are both
recognised and **not created**. A CDK `cloudtrail.Trail` deploys nothing on this release (the
deployment's result lists it), so a person who wants a trail locally makes it by hand.

### Console before the 2026-12-18 build

Two pages, from `src/frontend/src/features/cloudtrail/` and `src/frontend/src/api/cloudtrail/`:

- **Event history** (`/cloudtrail/events`): one lookup attribute (seven of the eight: no
  `EventId`) and a value, a relative time range (15 minutes, 1 hour, 24 hours, 7 days), newest
  first, 50 a page with "Load more", refreshed every 5 seconds. It starts at `ReadOnly` =
  `false`, as AWS's console does. Columns: time (local), event name, event source, username, and
  what the event names in `Resources`. A row expands to the event's record as pretty-printed
  JSON. A note under the form says the release records calls to ten services only and leaves
  `Resources` empty; that note comes from an earlier build, not from a probe kept here.
- **Trails** (`/cloudtrail/trails`): name and ARN, bucket and prefix, multi-region, logging,
  latest delivery (time, error, and the key of the newest log file, found by walking the
  bucket's `AWSLogs/` folders). Actions: start or stop logging, delete (confirmed). The create
  dialog takes a name, a bucket (picked from the instance's), a prefix, multi-region, and
  "let CloudTrail write to the bucket", which adds CloudTrail's two statements to the bucket's
  policy first.

Missing or awkward, against the use cases below:

- An event's detail is raw JSON only. Nothing summarises who called (identity type, ARN,
  access key), what it sent (`requestParameters`), what came back (`responseElements`) or how
  it failed (`errorCode`, `errorMessage`); there's no copy button, and nothing links to the
  console of the queue, bucket or role the call touched.
- Failed calls don't stand out, and nothing filters on them: LookupEvents can't, so it would
  be a filter on the loaded events.
- A value can't be clicked to look it up (event name, source, user, access key); the person
  retypes it in the form. `EventId` is missing from the attributes.
- Only relative ranges, ending now. No absolute range (`EndTime` is never sent), no "since I
  pressed this" start for watching one flow, no pause while reading.
- Polling an infinite query refetches every loaded page every 5 seconds, so after a few "Load
  more" presses each refresh is several LookupEvents calls (AWS limits it to two a second);
  new events don't stand out when they arrive.
- The default `ReadOnly` = `false` hides reads such as `GetObject` or `ReceiveMessage`, which is
  often what the person looks for; the form shows it, but the empty state doesn't say so.
- Trails: no trail page and no edit (`UpdateTrail`). Event selectors, Insights, tags,
  CloudWatch Logs, SNS, log file validation and KMS can be neither set nor seen, at create or
  later. `GetTrail` and most of `GetTrailStatus` (start and stop times, CloudWatch Logs and
  digest deliveries) go unused.
- The newest log file shows as a key in plain text: not a link to the S3 console
  (`/s3/$bucket?key=…` exists), and its records can't be read in place (the file is gzip).
- Each trail's row polls `GetTrailStatus` and walks six levels of S3 folders every 5 seconds;
  with several trails that's many calls for a value that changes every few minutes.
- Nothing tells a person that a stack's `AWS::CloudTrail::Trail` isn't created here.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies, gathered 2026-12-18:
GitHub code search counts, AWS's SDK code examples, and what the CDK's construct does. The SDK
examples repository (`awsdocs/aws-doc-sdk-examples`) couldn't be read from this session through
`gh`, so its list comes from the code library's pages instead.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| LookupEvents | 185 | 2,064 |
| DescribeTrails | 154 | 2,616 |
| GetTrailStatus | 125 | 1,544 |
| CreateTrail | 94 | 1,752 |
| StartLogging | 82 | (18,336, inflated by unrelated `start_logging(`) |
| UpdateTrail | 74 | |
| GetEventSelectors | 67 | |
| GetTrail | 66 | |
| ListTrails | 61 | |
| DeleteTrail | 60 | |
| StopLogging | 60 | |
| PutEventSelectors | 51 | 244 |
| PutInsightSelectors | 38 | |
| CreateEventDataStore | 22 | |
| AddTags | (253, mostly other services' `AddTagsCommand`) | |
| StartQuery | (365, mostly CloudWatch Logs' `StartQueryCommand`) | |

Other signals: `@aws-sdk/client-cloudtrail` in 651 TypeScript files; `new cloudtrail.Trail(`
in 275 TypeScript files and `cloudtrail.Trail(` in 177 Python files; `AWS::CloudTrail::Trail`
in 1,236 YAML files; `lookup_events(` with `cloudtrail` in 1,748 Python files. Counts are
GitHub's estimates, with forks, vendored code and tests, and far smaller than S3's: most
people meet CloudTrail through the console and the CDK, not their own code.

- **AWS's code library:** ten action examples and no basics scenario: CreateTrail,
  DeleteTrail, DescribeTrail, DescribeTrails, GetTrailStatus, ListTrails, LookupEvents,
  StartLogging, StopLogging, UpdateTrail. Nothing for event selectors, Insights or Lake.
  [code examples](https://docs.aws.amazon.com/code-library/latest/ug/cloudtrail_code_examples.html),
  [basics](https://docs.aws.amazon.com/code-library/latest/ug/cloudtrail_code_examples_basics.html)
- **The CDK:** `cloudtrail.Trail` creates a new S3 bucket by default, with log file
  validation on, multi-region, global service events on, all management events and no data
  events. Options: `sendToCloudWatchLogs` (a new log group with retention), `snsTopic`,
  `managementEvents` read-only or write-only, `addS3EventSelector` and `logAllS3DataEvents`,
  `addLambdaEventSelector`, `insightTypes`, `isOrganizationTrail`. `Trail.onEvent` makes an
  EventBridge rule on CloudTrail events. On this release none of it deploys (the type isn't
  created).
  [aws_cloudtrail](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_cloudtrail-readme.html)

Tiers:

- **Core:** LookupEvents, the most searched operation and the reason a local person opens
  CloudTrail at all (event history needs no trail). Then the trail basics: DescribeTrails,
  GetTrailStatus, CreateTrail, StartLogging, StopLogging, DeleteTrail, which every example and
  the console's first steps use.
- **Common:** UpdateTrail, GetTrail, ListTrails; Get/PutEventSelectors (management read/write,
  S3 and Lambda data events, the CDK's options); tags (cheap to show).
- **Rare or production-only:** Insights (selectors and data; 36 hours on AWS, meaningless on a
  quiet local instance), `ListPublicKeys`, `Get/PutEventConfiguration`, organization trails
  and delegated admins, and all of CloudTrail Lake, which AWS closes to new customers.

### Use cases

For a person running the emulator locally, most frequent first:

1. See which calls their code or a deployment made, and with what: find a call by name,
   service or access key, and read its identity, request parameters and response.
2. Find why something failed: the calls that ended in an error (`errorCode`, such as
   `AccessDenied` with auth on), and what the caller sent.
3. Watch a flow as it runs: trigger it (put an object, send a message, run a Lambda test),
   keep the event history open, and see the calls arrive in order, starting from "now".
4. Test code that consumes CloudTrail's output: a trail delivering log files to S3 (read by a
   Lambda on the bucket, or a parser), to CloudWatch Logs (metric filters, alarms), or events
   to an EventBridge rule (the CDK's `Trail.onEvent`). This needs a logging trail, and a look
   at what it delivered.
5. Stand in for a stack's trail: the release doesn't create `AWS::CloudTrail::Trail`, so the
   person makes a trail by hand to match the stack (bucket, prefix, policy, CloudWatch Logs).
6. Reset: stop logging or delete a trail. Event history can't be cleared (on AWS either), so
   "reset" means looking only at events since a moment.
7. Check what a trail records (event selectors, Insights): rare locally.

### How AWS presents it

Researched 2026-12-18 from the CloudTrail user guide; items marked (unverified) come from
general knowledge of the console, not from a page read.

- **Navigation:** Dashboard, Event history, Insights, Lake, Trails, Settings (unverified as a
  list).
- **Event history:** the last 90 days of management events in the region; no data events.
  Default columns: event name, event time, user name, event source, resource type, resource
  name; a preferences dialog sets page size (10, 25, 50), line wrap, striped rows, UTC or local
  time, and visible columns. One attribute filter at a time ("You cannot apply multiple
  attribute filters"), from eight: access key, event ID, event name, event source, read only,
  resource name, resource type, user name. Read only is `false` by default. Time range:
  relative (30 minutes, 1 hour, 12 hours, 1 day, custom) or absolute, in local time or UTC.
  Up to five events can be compared side by side. Download as CSV or JSON.
  [view-cloudtrail-events-console](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/view-cloudtrail-events-console.html)
- **An event's page:** event details (a summary), a "Resources referenced" table whose
  entries link to their consoles and to AWS Config's timeline, and the event record (JSON) at
  the bottom. (Same page.)
- **LookupEvents itself:** newest first; pages may hold fewer than `MaxResults` events, or
  none, and still carry a `NextToken`; two lookups a second per account and region.
  [API_LookupEvents](https://docs.aws.amazon.com/awscloudtrail/latest/APIReference/API_LookupEvents.html)
- **Create trail:** a wizard. Step 1: name, storage (new or existing bucket, prefix), SSE-KMS
  (on by default), log file validation, SNS notification, CloudWatch Logs (log group and role,
  new or existing), tags. Step 2, "Choose log events": management events (read, write; exclude
  KMS, exclude RDS Data API), data events (advanced selectors from templates, or basic
  selectors for S3, Lambda and DynamoDB), network activity events, Insights (API call rate,
  API error rate). Step 3: review. Every trail the console creates is multi-region.
  [create a trail](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/cloudtrail-create-a-trail-using-the-console-first-time.html)
- **A trail's page:** sections, each with its own Edit: general details, CloudWatch Logs,
  tags, management events, data events, Insights events, network activity events; the name
  can't change.
  [update a trail](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/cloudtrail-update-a-trail-console.html)
  Stop logging sits at the top of the trail's page and confirms first; Start logging in the
  same place.
  [turning off logging](https://docs.aws.amazon.com/en_us/awscloudtrail/latest/userguide/cloudtrail-turning-off-logging.html)
  The Trails list's columns (name, home region, multi-region, Insights, organization trail,
  S3 bucket, log group, status) are (unverified).
- **Log files:** `bucket/prefix/AWSLogs/<account>/CloudTrail/<region>/YYYY/MM/DD/<name>.json.gz`,
  with `CloudTrail-Insight` and others beside `CloudTrail`; delivered about 5 minutes after a
  call, not guaranteed. The console has no page that reads them; people open them from S3.
  [get-and-view-cloudtrail-log-files](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/get-and-view-cloudtrail-log-files.html)

### How others present it

- **Google Cloud (Logs Explorer, for Cloud Audit Logs):** audit logs are ordinary log entries,
  found with a query (`logName:"cloudaudit.googleapis.com"`) or a query builder (resource type,
  log name). A fields pane counts entries per value and adds a value to the query when chosen;
  a timeline shows counts over time; "Stream logs" shows entries as they're stored; "Jump to
  now" refreshes. Expanding an entry shows its fields, and a value's menu offers "Show
  matching entries" and "Hide matching entries", which rewrite the query. Worth taking: filter
  from a value in an entry; stream from now.
  [understanding audit logs](https://docs.cloud.google.com/logging/docs/audit/understanding-audit-logs),
  [Logs Explorer](https://docs.cloud.google.com/logging/docs/view/logs_viewer_v2?no_redirect=true)
- **Azure (Activity log):** opened from the menu of a VM or any other Azure item, it's already
  filtered to that item; "Add Filter" adds Azure's Resource, Resource type, Operation, Event
  initiated by and Event category; "Edit columns"; "Download as CSV". An event's Change history
  tab shows the item's changes 30 minutes either side of the operation. Worth taking: the
  history filtered to one thing, opened from that thing's page.
  [activity log](https://learn.microsoft.com/en-us/azure/azure-monitor/platform/activity-log)
- **LocalStack:** 17 of 60 operations; its example logs S3 data events through a trail and event
  selectors, then finds `PutObject` with LookupEvents. Its web console (LocalStack's "Resource
  Browser") creates trails, shows a trail's settings and lists the event history (event ID,
  time, source). Nothing distinctive.
  [cloudtrail](https://docs.localstack.cloud/aws/services/cloudtrail/)
- **CloudTrail Event Viewer (a browser tool by hidekazu-konishi.com):** paste LookupEvents
  output or a log file's JSON; columns timestamp, event name, event source, user type, source
  IP, region; events with an error code in red, root activity in a warning color; filters on
  name substring, source, identity type, error (has error, no error), read or write, and a UTC
  range, all applied to the loaded events; counts of top event names, IPs and users; a row
  expands to its JSON. Worth taking: errors in red; filters LookupEvents lacks, applied to what
  is loaded.
  [cloudtrail_event_viewer_tool](https://hidekazu-konishi.com/tools/cloudtrail_event_viewer_tool.html)
- **trailscraper (command line):** downloads a trail's log files from S3 for a time range and
  builds an IAM policy from the actions recorded. Worth noting: "which permissions did my code
  use" is a real local question. [trailscraper](https://pypi.org/project/trailscraper/0.4.4/)

Ideas ranked for a person running the emulator locally:

1. An event's detail with a summary above the JSON: identity (type, ARN, access key), source
   IP and user agent, request parameters, response, and error code and message; the things it
   names linked to their AWS Emulator UI consoles (a queue, a bucket, a role); a copy button (AWS's
   event page, made readable).
2. Failed calls in red, and filters on the loaded events that LookupEvents can't do: errors
   only, read or write alongside another attribute, a text match on event name (the viewer
   tool).
3. Click a value (event name, source, user, access key) to look it up, as Logs Explorer's
   "Show matching entries"; add `EventId`.
4. Follow from now: a "start from now" button that hides older events, new events marked as
   they arrive, and a pause (Logs Explorer's streaming, Jump to now). Refresh only the first
   page while following, which also fixes the polling cost.
5. Read a trail's delivered log files in place: list them by day, open one as its records
   (unzipped, the same layout as the event history), and link to the S3 console's object.
6. A trail's page with AWS's sections (general, CloudWatch Logs, tags, management events, data
   events, Insights) and Start or Stop logging at the top; a create form with log file
   validation, CloudWatch Logs and SNS, defaulting to multi-region as AWS's console does.
7. A link from other consoles into the event history filtered to that thing (Azure's
   activity log for one item): a queue's or bucket's page could open its events. Depends on the
   release filling `Resources` (see Probe).
8. Absolute time ranges, and UTC or local time (AWS's preferences).
9. Download as JSON (AWS, Azure, Logs Explorer); compare events side by side (AWS): rare
   locally, copy is enough.

### Probe

**Run 2026-12-19 on 1.0.1296** (the script below):

- Every service called was recorded (CloudTrail, DynamoDB, EC2, EventBridge, IAM, KMS, S3, SQS,
  STS…), reads and writes, with full records: `userIdentity`, `requestParameters`,
  `responseElements`, `tlsDetails`, `readOnly`, `eventCategory`. Failed calls carry
  `errorCode` and `errorMessage`.
- `Resources` is empty on every event, so lookups by `ResourceName` and `ResourceType` find
  nothing: the event history no longer offers them (the catalog's LookupEvents still does), and
  the Referenced tab says its links come from the request parameters.
- Log files reach S3 within seconds (AWS: about 5 minutes), at AWS's key layout, gzip of
  `{"Records": [...]}`; no digest files. `InsufficientS3BucketPolicyException` and
  `S3BucketDoesNotExistException` as AWS.
- CloudWatch Logs delivery checks the role (`InvalidCloudWatchLogsRoleArnException`); with no
  role, nothing was delivered.
- Basic and advanced event selectors, insight selectors and tags round-trip. The event history
  keeps recording after StopLogging, as AWS.

What the probe was written to look for, from the model and AWS's docs:

- Which services the event history records (AWS: every service's management events), and
  whether failed calls appear with `errorCode` and `errorMessage`.
- Whether `Resources` is filled, so `ResourceName` and `ResourceType` lookups find anything,
  and what each record holds (`userIdentity`, `requestParameters`, `responseElements`,
  `readOnly`, `eventType`, `sourceIPAddress`, `userAgent`).
- Each lookup attribute, `EventId` included; two attributes at once (AWS:
  `InvalidLookupAttributesException`); `EndTime` before `StartTime`
  (`InvalidTimeRangeException`); paging with a small `MaxResults`, newest first, no repeats.
- Whether `CreateTrail` refuses a bucket without CloudTrail's policy
  (`InsufficientS3BucketPolicyException`) or a missing bucket.
- After `StartLogging`: whether log files arrive, how soon, under which keys, gzip or not,
  with `{"Records": […]}`; whether `GetTrailStatus` reports `LatestDeliveryTime`; digest files
  when log file validation is on.
- Whether `UpdateTrail` with CloudWatch Logs delivers events to the log group; whether event
  selectors change what reaches the log files (read or write only, S3 data events).
- Tags, Insight selectors, `GetEventConfiguration` round trips; `StopLogging` stopping
  delivery but not the event history; `DeleteTrail` leaving its log files; the CloudTrail calls
  themselves in the history.

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes CloudTrail on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-cloudtrail.sh
set -uo pipefail

b=probe-trail-logs
t=probe-trail
tmp="$(mktemp -d)"
ct() { aws cloudtrail "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
since="$(date -u -d '-5 minutes' +%Y-%m-%dT%H:%M:%SZ)"
account="$(aws sts get-caller-identity --query Account --output text)"
region="$(aws configure get region || echo us-east-1)"
echo "account $account, region $region"

step "Event history before anything: LookupEvents with no attribute"
ct lookup-events --start-time "$since" --max-results 5 \
  --query 'Events[].[EventTime,EventName,EventSource,Username,ReadOnly]'
check "does LookupEvents with no StartTime default to the last 90 days, as AWS does?"

step "Calls of several services, to see which ones the release records"
aws sqs create-queue --queue-name probe-queue --output json >/dev/null 2>&1
aws s3api create-bucket --bucket "$b" >/dev/null 2>&1
aws iam create-user --user-name probe-user >/dev/null 2>&1
aws kms create-key --description probe --output json >/dev/null 2>&1
aws ssm put-parameter --name /probe/p --type String --value v >/dev/null 2>&1
aws logs create-log-group --log-group-name /probe/logs >/dev/null 2>&1
aws sns create-topic --name probe-topic >/dev/null 2>&1
aws secretsmanager create-secret --name probe-secret --secret-string s >/dev/null 2>&1
aws events put-rule --name probe-rule --event-pattern '{"source":["probe"]}' >/dev/null 2>&1
aws dynamodb create-table --table-name probe-table --billing-mode PAY_PER_REQUEST \
  --attribute-definitions AttributeName=id,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH >/dev/null 2>&1
aws lambda list-functions >/dev/null 2>&1
aws ec2 describe-vpcs >/dev/null 2>&1
aws sqs get-queue-url --queue-name no-such-queue >/dev/null 2>&1 # fails: errorCode?
sleep 3
ct lookup-events --start-time "$since" --max-results 50 \
  --query 'Events[].[EventSource,EventName]' |
  jq -c 'group_by(.[0]) | map({(.[0][0]): map(.[1])}) | add'
check "which services appear; AWS records every service's management events"

step "One event in full: the fields of Event and of its CloudTrailEvent record"
ct lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=CreateQueue \
  --start-time "$since" --max-results 1 >"$tmp/one.json"
jq '.Events[0] | del(.CloudTrailEvent)' "$tmp/one.json"
jq -r '.Events[0].CloudTrailEvent' "$tmp/one.json" | jq .
check "Resources is filled (AWS: [{ResourceType: AWS::SQS::Queue, ResourceName}])"
check "record has eventVersion, userIdentity (type, arn, accessKeyId), eventTime, eventSource,"
check "  eventName, awsRegion, sourceIPAddress, userAgent, requestParameters, responseElements,"
check "  requestID, eventID, readOnly, eventType AwsApiCall, managementEvent, recipientAccountId"

step "A failed call: errorCode and errorMessage in the record"
ct lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=GetQueueUrl \
  --start-time "$since" --max-results 1 |
  jq -r '.Events[0].CloudTrailEvent // empty' | jq '{errorCode, errorMessage, readOnly}'
check "AWS records failed calls with errorCode and errorMessage"

step "Each lookup attribute, one at a time"
eid="$(jq -r '.Events[0].EventId' "$tmp/one.json")"
key="$(jq -r '.Events[0].AccessKeyId' "$tmp/one.json")"
user="$(jq -r '.Events[0].Username' "$tmp/one.json")"
for attr in "EventName=CreateQueue" "EventSource=sqs.amazonaws.com" "ReadOnly=false" \
  "ReadOnly=true" "Username=$user" "AccessKeyId=$key" "EventId=$eid" \
  "ResourceType=AWS::SQS::Queue" "ResourceName=probe-queue"; do
  n="$(aws cloudtrail lookup-events --lookup-attributes \
    "AttributeKey=${attr%%=*},AttributeValue=${attr#*=}" --start-time "$since" \
    --output json | jq '.Events | length')"
  echo "$attr: $n events"
done
check "every attribute finds the CreateQueue event (ResourceName needs Resources filled)"

step "Two lookup attributes at once (AWS: InvalidLookupAttributesException)"
ct lookup-events --start-time "$since" --lookup-attributes \
  AttributeKey=EventName,AttributeValue=CreateQueue AttributeKey=ReadOnly,AttributeValue=false

step "Time range: EndTime before StartTime (AWS: InvalidTimeRangeException), and a narrow window"
ct lookup-events --start-time "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --end-time "$since"
ct lookup-events --start-time "$since" --end-time "$since" --query 'length(Events)'

step "Paging: MaxResults 2, newest first, then the next page with NextToken"
p1="$(aws cloudtrail lookup-events --start-time "$since" --max-results 2 --no-paginate \
  --output json)"
echo "$p1" | jq '{times: [.Events[].EventTime], NextToken: (.NextToken != null)}'
tok="$(echo "$p1" | jq -r '.NextToken // empty')"
if [ -n "$tok" ]; then
  aws cloudtrail lookup-events --start-time "$since" --max-results 2 --next-token "$tok" \
    --no-paginate --output json | jq '{times: [.Events[].EventTime]}'
else check "no NextToken at MaxResults 2"; fi
check "are pages in descending EventTime, with no event repeated across pages?"

step "EventCategory insight (AWS: only Insights events, none here)"
ct lookup-events --event-category insight --start-time "$since" --query 'length(Events)'

step "CreateTrail without a bucket policy (AWS: InsufficientS3BucketPolicyException)"
ct create-trail --name "$t" --s3-bucket-name "$b"

step "PutBucketPolicy for CloudTrail, then CreateTrail with a prefix"
cat >"$tmp/policy.json" <<JSON
{"Version":"2012-10-17","Statement":[
 {"Effect":"Allow","Principal":{"Service":"cloudtrail.amazonaws.com"},
  "Action":"s3:GetBucketAcl","Resource":"arn:aws:s3:::$b"},
 {"Effect":"Allow","Principal":{"Service":"cloudtrail.amazonaws.com"},
  "Action":"s3:PutObject","Resource":"arn:aws:s3:::$b/audit/AWSLogs/$account/*",
  "Condition":{"StringEquals":{"s3:x-amz-acl":"bucket-owner-full-control"}}}]}
JSON
aws s3api put-bucket-policy --bucket "$b" --policy "file://$tmp/policy.json"
ct create-trail --name "$t" --s3-bucket-name "$b" --s3-key-prefix audit \
  --is-multi-region-trail --enable-log-file-validation --tags-list Key=env,Value=dev
check "CreateTrail on a missing bucket (AWS: S3BucketDoesNotExistException)"
ct create-trail --name probe-missing --s3-bucket-name no-such-bucket-probe

step "DescribeTrails, ListTrails, GetTrail"
ct describe-trails
ct list-trails
ct get-trail --name "$t"
check "HomeRegion, TrailARN, LogFileValidationEnabled, IncludeGlobalServiceEvents (default true)"

step "GetTrailStatus before logging (AWS: IsLogging false)"
ct get-trail-status --name "$t"

step "StartLogging, more calls, then wait for a log file"
ct start-logging --name "$t"
ct get-trail-status --name "$t" --query '{IsLogging:IsLogging,Start:StartLoggingTime}'
aws sqs create-queue --queue-name probe-queue-2 >/dev/null 2>&1
aws s3api put-object --bucket "$b" --key data/x.txt --body "$tmp/policy.json" >/dev/null 2>&1
for i in $(seq 1 24); do
  n="$(aws s3api list-objects-v2 --bucket "$b" --prefix audit/AWSLogs/ \
    --query 'length(Contents || `[]`)' --output text)"
  [ "$n" != 0 ] && break
  sleep 5
done
aws s3api list-objects-v2 --bucket "$b" --prefix audit/AWSLogs/ --query 'Contents[].[Key,Size]'
check "keys follow audit/AWSLogs/<account>/CloudTrail/<region>/YYYY/MM/DD/<name>.json.gz;"
check "  how long until the first file (AWS: about 5 minutes)"
check "  digest files under CloudTrail-Digest/ (log file validation is on)"
first="$(aws s3api list-objects-v2 --bucket "$b" --prefix "audit/AWSLogs/$account/CloudTrail/" \
  --query 'Contents[0].Key' --output text)"
if [ "$first" != None ]; then
  aws s3api head-object --bucket "$b" --key "$first" \
    --query '{ContentType:ContentType,ContentEncoding:ContentEncoding}'
  aws s3api get-object --bucket "$b" --key "$first" "$tmp/log.gz" >/dev/null
  gunzip -c "$tmp/log.gz" | jq '{records: (.Records | length), names: [.Records[].eventName]}'
  check "a gzip of {\"Records\": [...]}, the same records LookupEvents returns"
  check "is the trail's own PutObject recorded (RecursiveLogging default true)?"
  check "is the S3 PutObject (a data event) in the file with no event selector? AWS: no"
else check "no log file after 2 minutes"; fi
ct get-trail-status --name "$t" \
  --query '{Delivered:LatestDeliveryTime,Error:LatestDeliveryError,Digest:LatestDigestDeliveryTime}'

step "UpdateTrail: drop the prefix, turn off multi-region, add CloudWatch Logs"
aws logs create-log-group --log-group-name /probe/trail >/dev/null 2>&1
group_arn="$(aws logs describe-log-groups --log-group-name-prefix /probe/trail \
  --query 'logGroups[0].arn' --output text)"
ct update-trail --name "$t" --no-is-multi-region-trail \
  --cloud-watch-logs-log-group-arn "$group_arn" \
  --cloud-watch-logs-role-arn "arn:aws:iam::$account:role/probe-trail-role"
ct get-trail --name "$t" --query 'Trail.[IsMultiRegionTrail,CloudWatchLogsLogGroupArn]'
check "AWS checks the role exists (InvalidCloudWatchLogsRoleArnException); does the release?"
aws sqs create-queue --queue-name probe-queue-3 >/dev/null 2>&1
sleep 10
aws logs describe-log-streams --log-group-name /probe/trail --query 'logStreams[].logStreamName'
check "are events delivered to the log group (AWS: stream <account>_CloudTrail_<region>)?"

step "Event selectors: basic, then advanced; GetEventSelectors"
ct put-event-selectors --trail-name "$t" --event-selectors \
  '[{"ReadWriteType":"WriteOnly","IncludeManagementEvents":true,
     "DataResources":[{"Type":"AWS::S3::Object","Values":["arn:aws:s3:::'"$b"'/"]}]}]'
ct get-event-selectors --trail-name "$t"
ct put-event-selectors --trail-name "$t" --advanced-event-selectors \
  '[{"Name":"Management","FieldSelectors":[{"Field":"eventCategory","Equals":["Management"]}]}]'
ct get-event-selectors --trail-name "$t"
check "does WriteOnly stop read events reaching the log files? does an S3 data selector add"
check "  PutObject to the files? (AWS: yes to both; data events never in LookupEvents)"

step "Insight selectors (AWS: needs write management events)"
ct put-insight-selectors --trail-name "$t" \
  --insight-selectors '[{"InsightType":"ApiCallRateInsight"}]'
ct get-insight-selectors --trail-name "$t"
ct get-trail --name "$t" --query 'Trail.[HasCustomEventSelectors,HasInsightSelectors]'

step "Tags: ListTags, AddTags, RemoveTags"
arn="$(aws cloudtrail get-trail --name "$t" --query Trail.TrailARN --output text)"
ct list-tags --resource-id-list "$arn"
ct add-tags --resource-id "$arn" --tags-list Key=team,Value=x
ct remove-tags --resource-id "$arn" --tags-list Key=env
ct list-tags --resource-id-list "$arn"

step "GetEventConfiguration (newer operation)"
ct get-event-configuration --trail-name "$t"

step "StopLogging; GetTrailStatus; do new calls still reach the event history?"
ct stop-logging --name "$t"
ct get-trail-status --name "$t" --query '{IsLogging:IsLogging,Stop:StopLoggingTime}'
aws sqs create-queue --queue-name probe-queue-4 >/dev/null 2>&1
sleep 3
ct lookup-events --lookup-attributes AttributeKey=ResourceName,AttributeValue=probe-queue-4 \
  --start-time "$since" --query 'length(Events)'
ct lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=CreateQueue \
  --start-time "$since" --query 'length(Events)'
check "AWS: event history records with or without trails; trails only add delivery"

step "DeleteTrail; its log files stay; a deleted trail's name is free again"
ct delete-trail --name "$t"
ct describe-trails --query 'trailList[].Name'
aws s3api list-objects-v2 --bucket "$b" --prefix audit/ --query 'length(Contents || `[]`)'
ct get-trail-status --name "$t"
check "GetTrailStatus on a deleted trail (AWS: TrailNotFoundException)"

step "The CloudTrail calls themselves in the history (eventSource cloudtrail.amazonaws.com)"
ct lookup-events \
  --lookup-attributes AttributeKey=EventSource,AttributeValue=cloudtrail.amazonaws.com \
  --start-time "$since" --query 'Events[].EventName'
check "AWS records CreateTrail, StartLogging and LookupEvents (read-only) as management events"
rm -rf "$tmp"
```

## Plan

The probe hasn't run (this session couldn't download the release), so every line below that
rests on how the emulator behaves says so, and names the probe check it waits on as "Probe:
<check>", in the words of the Probe section above. Each such part is built so that it degrades
to what works today when the probe says no.

### Operations

Through `sdkCall` (typed, from the renderer) unless marked **engine**. No new protocol method:
reading a trail's log file uses the existing `s3.read` (the first 1 MiB of an object, as base64),
and the renderer unzips it with the browser's own `DecompressionStream("gzip")`, which needs no
package. A log file over 1 MiB comes back cut off, and the page says so and links to the S3
console's object instead. (The alternative, a `cloudtrail.readLogFile` method that unzips in the
main process with no cap, is listed under Needs permission; the recommended layout doesn't need
it.)

**Core**

| Operation | Page | For |
| --- | --- | --- |
| LookupEvents | Event history | already there; adds `EventId`, `EndTime`, following |
| LookupEvents (`EventId`) | the event's panel | reopening an event from the URL |
| DescribeTrails | Trails | already there |
| GetTrailStatus | Trails, the trail's page | already there; every delivery and its error |
| CreateTrail | Trails | already there; more settings in the dialog |
| StartLogging, StopLogging | Trails, the trail's page | already there; Stop confirms first |
| DeleteTrail | Trails, the trail's page | already there (confirmed) |

Event history's lookup gains `EventId` among the attributes, an absolute range (`EndTime`), and,
while following, a re-read of the first page only. Reopening an event by `EventId` after a reload
waits on Probe: "each lookup attribute, `EventId` included". The trail's page shows all of
GetTrailStatus: start and stop times, and the S3, CloudWatch Logs, digest and SNS deliveries,
each with its error. The create dialog gains log file validation, an SNS topic and tags, and
starts multi-region, as AWS's console does. Stop logging confirms, as AWS's console does.

**Common**

| Operation | Page | For |
| --- | --- | --- |
| GetTrail | the trail's page | every setting of one trail |
| UpdateTrail | the trail's page | Edit on each section |
| GetEventSelectors, PutEventSelectors | the trail's page | "Events recorded" |
| ListTags, AddTags, RemoveTags | the trail's page | tags, as ACM's certificate page does |
| GetInsightSelectors | the trail's page | shown, read only, in "Events recorded" |
| (S3) ListObjectsV2, `s3.read` | the trail's page | "Log files": by day; one opened |
| (other services) list operations | the trail's dialogs | pickers |
| (`resourceTypes.list`) | Trails | "the release doesn't create a stack's trail" |

UpdateTrail edits storage (bucket, prefix), log file validation, the SNS topic, CloudWatch Logs
(log group and role), the KMS key, multi-region and global service events. "Events recorded"
sets management events (all, read only, write only, none) and S3 and Lambda data events through
basic selectors, and shows advanced selectors as JSON, edited as a JSON document; Insight
selectors are shown but not set (AWS: Insights take up to 36 hours). "Log files" lists the
trail's files by day, newest first, and opens one as its records through `s3.read` (**engine**,
exists; already used to find the newest file). The pickers choose a bucket, SNS topic, log
group, IAM role and KMS key through those consoles' existing clients. The Trails page's note
that this release doesn't create `AWS::CloudTrail::Trail` comes from the engine's coverage
(`resourceTypes.list`, **engine**, exists; ontology rule 5).

**Left out**, reachable from the generic console and the catalog (ontology rule 12):

- All of CloudTrail Lake (36 operations: event data stores, channels, imports, queries,
  dashboards, federation, resource policies): AWS closes it to new customers from 2026-05-31,
  so a person starting today won't meet it.
- `ListTrails`: DescribeTrails already returns every trail with its settings in one call; on one
  local region, ListTrails adds nothing.
- `PutInsightSelectors`, `ListInsightsData`, `ListInsightsMetricData`: Insights need hours of a
  baseline on AWS and mean nothing on a quiet local instance; the trail's page shows what is set.
- `Get/PutEventConfiguration`: newer, for trails and event data stores alike; rare, and
  untested here (Probe: `GetEventConfiguration` round trip).
- `ListPublicKeys` (log file validation's digest keys): rare; the trail's page shows digest
  deliveries from GetTrailStatus.
- Organization trails (`IsOrganizationTrail`): no organization on a local instance.
- `RegisterOrganizationDelegatedAdmin`, `DeregisterOrganizationDelegatedAdmin`: not implemented.
- Download as CSV or JSON, and comparing events side by side: rare locally; the event's panel
  copies its record.

### Workflows

- See which calls code made, and with what: look up by event name, source, user or access key
  (or click such a value in an event), open an event, read its summary: who called (identity
  type, ARN, access key), source IP and user agent, request parameters, response, error
  (LookupEvents), on Event history and the event's panel. What the summary can show waits on
  Probe: "what each record holds".
- Find why something failed: turn on "Errors only", which filters the loaded events on
  `errorCode` (LookupEvents can't), failed rows in red; open one for its error code and message
  and what it sent (LookupEvents), on Event history. Probe: "whether failed calls appear with
  `errorCode` and `errorMessage`".
- Watch a flow as it runs: press "Follow from now", run the flow elsewhere, see its calls
  arrive at the top, each marked new for a few seconds; Pause to read; Resume (LookupEvents,
  first page only, every 3 seconds while the window is visible, merged by event ID), on Event
  history. **Polls** while following. Probe: "paging with a small `MaxResults`, newest first,
  no repeats".
- Look at an absolute range: pick a start and end in local time (LookupEvents with `StartTime`
  and `EndTime`), on Event history. Probe: "`EndTime` before `StartTime`".
- Jump to what a call touched: from an event, follow a link to the queue, bucket, role, key or
  function in its AWS Emulator UI console, from its `Resources` or, failing that, from the request
  parameters of the services that have a custom console (LookupEvents), on the event's panel.
  Probe: "whether `Resources` is filled".
- Make a trail that delivers to S3: name, bucket (with "let CloudTrail write to the bucket"),
  prefix, log file validation, SNS topic, tags, then start logging (PutBucketPolicy,
  CreateTrail, AddTags, StartLogging), on Trails. Probe: "whether `CreateTrail` refuses a
  bucket without CloudTrail's policy".
- Read what a trail delivered: open the trail, its Log files section lists files by day; open
  one as its records, in the event history's table, or open it in the S3 console (GetTrail,
  ListObjectsV2, `s3.read`), on the trail's page. **Polls** the newest day every 30 seconds
  while the page is open and the trail is logging. Probe: "whether log files arrive, how soon,
  under which keys, gzip or not".
- Deliver to CloudWatch Logs: pick a log group and a role (or create the role, with
  CloudTrail's trust policy and `logs:CreateLogStream` and `logs:PutLogEvents`, as Lambda's
  console creates a basic execution role), save, and follow the link to the log group
  (UpdateTrail; IAM CreateRole, PutRolePolicy), on the trail's page. Probe: "whether
  `UpdateTrail` with CloudWatch Logs delivers events to the log group".
- Stand in for a stack's trail: the Trails page notes that the release doesn't create
  `AWS::CloudTrail::Trail`; the person creates one and edits its sections to match the stack
  (CreateTrail, UpdateTrail, PutEventSelectors), on Trails and the trail's page.
- Choose what a trail records: management events (all, read only, write only, none), S3 data
  events for a bucket or prefix, Lambda data events for a function, or advanced selectors as
  JSON (Get/PutEventSelectors), on the trail's page. Probe: "whether event selectors change what
  reaches the log files".
- Tag a trail: add or remove tags (ListTags, AddTags, RemoveTags; removing confirms, as on
  ACM's page), on the trail's page.
- Reset: stop logging (**destructive**: confirms, as AWS's console does), or delete a trail
  (**destructive**: confirms, and says its log files stay in the bucket), on Trails and the
  trail's page; event history can't be cleared, so "Follow from now" is the reset for reading.
  Probe: "`DeleteTrail` leaving its log files".

Trails stop polling every 5 seconds for every row: the Trails page reads each trail's status
every 30 seconds and no longer walks the bucket's folders (the trail's page does, for one trail).

### Layouts

**A. Today's pages, extended.** Pages unchanged: Event history (`/cloudtrail/events`) and Trails
(`/cloudtrail/trails`); the left panel still lists "Event history" and "Trails". Event history
gains `EventId`, an absolute range, "Errors only" and a read/write filter on the loaded events,
"Follow from now" with Pause, failed rows in red, and a row that expands to a summary above
the JSON, with a copy button and values that look themselves up when clicked. Trails gains an
Edit dialog per trail (UpdateTrail, event selectors and tags in three tabs) and a Log files
dialog that lists a trail's files and opens one as its records. Serves the event workflows well;
a trail's settings, its deliveries and its log files are three dialogs over a table, cramped
for CloudWatch Logs and event selectors, and nothing shows a trail's whole configuration at a
glance. Resembles today's console plus ACM's dialogs. About 6 new files.

```
CloudTrail > Event history
Event history                                   [Follow from now]  [Pause]
[Event name v] [CreateQueue        ] [Last hour v]  [Look up]
[x] Errors only   [Reads and writes v]           Showing 3 of 50 loaded
+----------------------------------------------------------------------------+
| v 10:02:14  CreateQueue   sqs.amazonaws.com    emulator     smoke-queue    |
|   Called by IAMUser arn:aws:iam::000000000000:user/emulator  AKIA… [copy]  |
|   Request  {"queueName": "smoke-queue"}                                    |
|   Error    QueueAlreadyExists: A queue already exists with the same name   |
|   Record   { "eventVersion": "1.08", ... }                     [Copy JSON] |
| > 10:01:58  GetQueueUrl   sqs.amazonaws.com    emulator                    |
+----------------------------------------------------------------------------+
```

**B. Event history with an event's panel, and a trail's page (recommended).** Event history
(`/cloudtrail/events`) keeps its table and gains the same filters, follow and red rows as A;
choosing an event opens a panel at the side (`?event=<EventId>` in the URL, so a reload reopens
it), as S3's object panel and SSM's parameter panel do: Summary (who, from where, error),
Request, Response, Resources (links to their AWS Emulator UI consoles) and Record (JSON, copy). The
table stays in view and keeps following while the panel is open. Trails (`/cloudtrail/trails`)
keeps its list, lighter (status every 30 seconds, no folder walk), and each name opens the
trail's page (`/cloudtrail/trails/$trail`) with AWS's sections, each with its own Edit: General
(storage, validation, SNS, KMS, multi-region), Status (logging, start and stop, each
delivery and its error), CloudWatch Logs, Events recorded (selectors, Insights read only),
Log files, Tags; Start or Stop logging and Delete at the top. The left panel is unchanged:
"Event history", "Trails". Serves every workflow: reading an event without losing the list
or the follow, and a trail's configuration and deliveries in one place; a narrow window
squeezes the panel. Resembles S3's objects page with its panel, and ACM's and RDS's detail pages.
No new component (the panel is a plain aside, as S3's). About 13 new files.

```
CloudTrail > Event history                                   [Follow from now]
[Event name v] [CreateQueue   ] [Last hour v] [Look up]  [x] Errors only
+-------------------------------------------+ +------------------------------+
| Time      Event name   Source    User     | | CreateQueue            [x]   |
| 10:02:14  CreateQueue  sqs       emulator | | Summary|Request|Response|Rec |
| 10:01:58  GetQueueUrl  sqs       emulator | | Failed: QueueAlreadyExists   |
| 10:01:40  PutObject    s3        emulator | | By IAMUser emulator          |
|           (new) ...                       | |   key AKIA… [look up]        |
|                                           | | From 127.0.0.1, aws-cli/2    |
|                                           | | Resources                    |
|                                           | |   smoke-queue -> SQS console |
|                                           | | [Copy JSON]                  |
+-------------------------------------------+ +------------------------------+
```

```
CloudTrail > Trails > smoke-trail
smoke-trail          Logging            [Stop logging] [Delete]
General                                                     [Edit]
  Bucket smoke-bucket/audit · Multi-region yes · Validation on · SNS none
Status
  Started 10:00 · Latest delivery 10:05 (no error) · Digest 10:05
CloudWatch Logs                                             [Edit]
  Not delivering
Events recorded                                             [Edit]
  Management: all · Data: S3 smoke-bucket/ · Insights: none
Log files                                         [2026-12-18 v]
  10:05  000000000000_CloudTrail_us-east-1_…json.gz  12 records [Open] [S3]
Tags                                                        [Add]
  env = dev  [x]
```

**C. An event's own page, and a trail's page with tabs.** Event history as in B, but choosing
an event opens its own page (`/cloudtrail/events/$event`, by event ID) with AWS's layout: event
details, a Resources referenced table with links, and the record (JSON) below; the trail's page
(`/cloudtrail/trails/$trail`) puts the sections in tabs: Details, Events recorded, Log files,
Tags. The left panel is unchanged. Serves reading one event in depth, with room for long
request and response documents; going back and forth between events is slow, and following
stops while the person reads (the history's state lives in the URL, so it's restored on Back).
Resembles AWS's own event page, and IAM's role page and RDS's database tabs. No new component
(tabs exist). About 13 new files.

```
CloudTrail > Event history > CreateQueue
CreateQueue                                    10:02:14 · Failed      [Copy JSON]
Event details
  Source sqs.amazonaws.com · User emulator · Key AKIA… · IP 127.0.0.1
  Error QueueAlreadyExists: A queue already exists with the same name
Resources referenced
  AWS::SQS::Queue   smoke-queue     [Open in SQS]
Event record
+--------------------------------------------------------------------------+
| { "eventVersion": "1.08", "userIdentity": { ... }, ...                   |
+--------------------------------------------------------------------------+
```

**D. A capture page for one flow, beside today's pages.** Event history and Trails as in A,
plus a third page, Capture (`/cloudtrail/capture`, "Capture" in the left panel): Start notes the
moment, the person runs their flow, and the page shows every call since, oldest first with the
newest at the bottom (as CloudWatch Logs' stream events tail), polling until Stop; beside it,
"Actions used": the distinct `service:Action` pairs (from `eventSource` and `eventName`) with
counts and failures, and "Copy as IAM policy" (trailscraper's idea: which permissions the code
used). Serves watching a flow and writing a least-privilege policy for it very well; a second
page for the same lookups, and a trail's settings stay cramped as in A. Mapping `eventSource` to
an IAM prefix is mostly the host's first part, with known exceptions (`monitoring` is
`cloudwatch`, `email` is `ses`), so the policy is a draft to check. Resembles CloudWatch Logs'
`use-log-tail.ts` and the Lambda console's test run. Needs a word for this: "capture" would be
a new domain term (ask first). About 9 new files.

```
CloudTrail > Capture                       Capturing since 10:01:30   [Stop]
+---------------------------------------------+ +---------------------------+
| 10:01:31  CreateBucket    s3        ok      | | Actions used (5)          |
| 10:01:32  PutObject       s3        ok      | |  s3:CreateBucket       1  |
| 10:01:33  CreateQueue     sqs       ok      | |  s3:PutObject          2  |
| 10:01:33  SendMessage     sqs       ok      | |  sqs:CreateQueue       1  |
| 10:01:34  PutObject       s3        Denied  | |  sqs:SendMessage       1  |
|                                  (polling)  | | [Copy as IAM policy]      |
+---------------------------------------------+ +---------------------------+
```

Recommended: **B**. It keeps both routes and the smoke test's steps, answers the top three use
cases without leaving the list or stopping a follow (the S3 and SSM panels' pattern, already
chosen for S3), and gives trails one page with AWS's sections, which use cases 4 and 5 need and
three dialogs can't hold. D's capture and "Actions used" could come later as a panel tab or a
page, once the probe shows the release records every service.

### Needs permission

- No new `@aws-sdk/client-*` package: `@aws-sdk/client-cloudtrail` and the `CloudTrail`
  namespace in `src/engine/src/sdk.ts` already exist, as do S3's, SNS's, CloudWatch Logs',
  IAM's and KMS's for the pickers.
- No new npm dependency: gzip is unzipped with the browser's built-in `DecompressionStream`.
- No new shadcn component for A, B or C (alert-dialog, dialog, tabs, select, switch, checkbox,
  input, textarea, table and badge exist; the panel is a plain aside, as S3's and SSM's). D
  needs none either.
- No new protocol method for the recommended layout: it uses `s3.read` and
  `resourceTypes.list`, which exist. Only if Andrew wants log files over 1 MiB read in place:
  a `cloudtrail.readLogFile` method (bucket and key; unzips in the main process; not
  `mainOnly`, not destructive).
- No new ontology term for A, B or C: event, event history, trail, log file, event selector,
  digest and Insights are CloudTrail's own words, as delete marker is S3's. D's "capture" would
  be a new term.

### Decision

2026-12-18: Andrew approved the research. On 2026-12-18 (18:23 UTC) he approved layout **B**
with the words "Build with those": event history with an event's panel beside it
(`/cloudtrail/events?event=<EventId>`), and a page for each trail (`/cloudtrail/trails/$trail`)
with AWS's sections. The open questions are settled as follows:

- Event history shows every call by default, with no `ReadOnly` filter: reads such as
  `GetObject` are often what a local person looks for. `ReadOnly` stays one of the eight lookup
  attributes, and a "Reads or writes" filter narrows the events already loaded.
- Log files over 1 MiB (what `s3.read` reads at most) link to the S3 console at that object,
  instead of a new `cloudtrail.readLogFile` engine method.
- The CloudWatch Logs section doesn't offer Create role: it picks an existing log group and an
  existing IAM role.
- Build doesn't wait for the probe. Each part that rests on the emulator's behaviour degrades to
  what works today (an empty Referenced tab, no log files, no CloudWatch Logs delivery time).

No new package, component, protocol method or term. "Referenced" is the panel tab's label for
the event's `Resources` member, CloudTrail's own name for what an event names; the code calls
them `resources`, as the model does.

## Build

2026-12-18, layout B.

Files added (all under `src/frontend/`):

- `src/features/cloudtrail/`: `event-panel.tsx` (the event's panel: Summary, Request, Response,
  Referenced and Record tabs, with lookups from each value and "Open in AWS Emulator UI" links through
  CloudFormation's `resource-pages.ts`), `trail-page.tsx` (the trail's page), `trail-general.tsx`
  (general settings and their Edit dialog), `trail-logs.tsx` (CloudWatch Logs group and role),
  `trail-events-recorded.tsx` (basic and advanced event selectors; Insights shown read-only),
  `trail-log-files.tsx` (log files by day, each file's records; over 1 MiB links to S3),
  `trail-tags.tsx` (a copy of ACM's `certificate-tags.tsx`, adapted), `logging-button.tsx`
  (start or stop logging), and plain logic tested under Node: `events.ts` (time ranges,
  filters, merging followed events, lookups and links from an event), `selectors.ts` (event
  selectors to and from the form), `log-files.ts` (folders to days, gunzip with
  `DecompressionStream`, records), `trail-form.ts` (tags, settings and the members an update
  changes), `labels.ts`. (`events.ts`, `selectors.ts` and `log-files.ts` have since moved to
  `src/api/cloudtrail/`, beside the client that uses them.)
- `test/`: `cloudtrail-events.test.ts`, `cloudtrail-selectors.test.ts`,
  `cloudtrail-log-files.test.ts`, `cloudtrail-trail-form.test.ts`.

Files changed:

- `src/api/cloudtrail/client.ts`, `map.ts`, `queries.ts`: all eight lookup attributes, custom
  time ranges, a lookup by event ID, the event's identity, request, response and error, full
  trail details and status, UpdateTrail, event selectors (basic and advanced), Insights, tags,
  and log files by day; following polls from the moment it started. The old latest-log-file
  walk is gone.
- `src/features/cloudtrail/event-history-page.tsx`: no default filter, all eight attributes,
  a custom range, "Errors only" and "Reads or writes" filters, Follow from now with Pause and
  Stop following, failed calls marked, and the event's panel from `?event=`.
- `src/features/cloudtrail/trails-page.tsx` and `create-trail-dialog.tsx`: each trail's name
  opens its page; creating one (log file validation on, SNS topic and tags optional) opens it;
  a note says the release doesn't create `AWS::CloudTrail::Trail` from a stack.
- `test/cloudtrail-map.test.ts`: the new mappings.
- Shared files, left to the parent session as exact edits in `/tmp/cloudtrail/shared-edits.md`:
  `src/frontend/src/router.tsx` (the `event` search on `/cloudtrail/events`, and the new
  `/cloudtrail/trails/$trail` route) and `src/desktop/test/smoke.mjs`. `service-views.ts` needs
  no change: the trail's page sits under Trails' path.

Smoke step: look up Event name `CreateQueue`, open smoke-queue's event in the panel, read its
Event source and its Record (`25-cloudtrail-events`); follow from now, then stop following;
create smoke-trail with smoke-bucket, which opens its page; start logging; add the tag
`env=smoke`; see Events recorded (`25-cloudtrail-trail`).

Checks: none ran in this session (no node_modules, and the Nix dev shell can't download the emulator). To run on Andrew's machine: just verify, just smoke-desktop 9483 and its screenshots, just check, and the probe in the Research section.

Besides that: plain `node --test` ran on the UI's unit tests, which import only the repo's own
files: the 44 CloudTrail tests pass, and the whole `src/frontend/test/` folder passes 444 of
444. Neither Biome nor `tsc` ran, so `just fmt` may rewrap a few lines.

Left for the next iteration:

- Done in iteration 2 (see Probe): the probe, and the parts that wait on it: which services
  the release records, whether `Resources`, `errorCode`, `responseElements` and `readOnly` are filled, whether log files
  reach S3 and CloudWatch Logs, and whether advanced selectors and Insights round-trip.
- Create role in the CloudWatch Logs section (declined for now).
- A name filter over loaded events, CSV or JSON download, and comparing two events.
- `PutInsightSelectors` (Insights is read-only here), `ListTrails` across regions, and Lake.
- Share the tags section with ACM's `certificate-tags.tsx`, which it copies.

## Iterations

- 2026-12-19: ran the probe; dropped the resource name and type lookups (this release fills no Resources). Claude's call (review delegated).
