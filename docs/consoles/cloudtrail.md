# CloudTrail console (`cloudtrail`)

Status: plan
Release: 1.0.1296 · Category: Management & Governance · Custom console: Event history
(`/cloudtrail/events`, LookupEvents by one attribute and a relative time range, each event's
record as JSON) and Trails (`/cloudtrail/trails`, create, start and stop logging, delete)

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

### Current console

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
   names linked to their Slipwork consoles (a queue, a bucket, a role); a copy button (AWS's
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

Not run yet: this session couldn't download the release (2026-12-18). Run it before the plan.

What it should look for, from the model and AWS's docs:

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

Waiting on Andrew's sign-off of the research.

### Operations

<The operations the console calls, by tier, each with the page that calls it. Out of scope,
each with why.>

### Workflows

<Each as: the person wants to <goal>: <steps> (<operations>), on <page>.>

### Layouts

<2 to 5 options. Each: its pages and routes, the left panel's page labels, an ASCII sketch of
the main page, which workflows it serves well and badly, the existing console it resembles,
and its rough size. Mark the recommended one.>

### Decision

<The layout chosen, any changes asked for, and the date. New terms or rules the ontology
needed, and whether they were approved. The `@aws-sdk/client-*` package, and whether adding
it was approved.>

## Build

<Files added and changed, the smoke test's step, the checks run and their results, and what's
left for the next iteration.>

## Iterations

<One line per pass after the first: date, what changed, why.>
