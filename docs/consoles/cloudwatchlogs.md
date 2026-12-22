# CloudWatch Logs console (`cloudwatchlogs`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Management & Governance · Custom console: Log groups
(`/cloudwatchlogs`: filtered by what their names contain; create with a retention, delete) and a
log group (`/cloudwatchlogs/$group`: ARN, created, stored, retention to change; Write a log
event; tabs Live (every stream followed at once, with a filter pattern), Log streams (one
stream's events followed every 3 s), Search (a filter pattern and a relative time range),
Insights (a query, the group's fields, results, a row's record) and Settings (deletion
protection, tags, metric filters, a pattern tester))

## Research

### Model

118 operations, all 118 implemented (JSON 1.1, API 2014-03-28). The model binds no model
resources; a log group is addressed by its name (`logGroupName`) or, in newer operations, by
`logGroupIdentifier` (a name or an ARN). Member names are camelCase, as the model has them.

Two operations have a streaming output, which AWS Emulator UI's calls refuse: `StartLiveTail` (an
event stream of new events) and `GetLogObject` (a large logging object). Live Tail in a console
would need an engine method of its own, or polling with `FilterLogEvents` instead.

The nouns that matter for a console:

- LogGroup: `CreateLogGroup` (`tags`, `kmsKeyId`, `logGroupClass`, `deletionProtectionEnabled`),
  `DescribeLogGroups` (paginated; `logGroupNamePrefix` or `logGroupNamePattern`, a substring),
  `ListLogGroups` (the newer list: name, ARN and class only), `DeleteLogGroup`,
  `PutLogGroupDeletionProtection`. A described group carries `retentionInDays`, `storedBytes`,
  `metricFilterCount`, `kmsKeyId`, `logGroupClass` (`STANDARD`, `INFREQUENT_ACCESS`, `DELIVERY`,
  `ESSENTIALS`), `dataProtectionStatus`, `deletionProtectionEnabled`, and two ARNs: `arn` ends
  in `:*`, `logGroupArn` doesn't (the one tags take).
- RetentionPolicy: `PutRetentionPolicy` (22 allowed values, 1 day to 10 years),
  `DeleteRetentionPolicy` (never expire).
- Tags: `TagResource`, `UntagResource`, `ListTagsForResource` on the group's ARN; the older
  `TagLogGroup`, `UntagLogGroup`, `ListTagsLogGroup` are "on the path to deprecation".
- LogStream: `CreateLogStream`, `DescribeLogStreams` (paginated; a name prefix, or ordered by
  `LastEventTime`), `DeleteLogStream`. A stream carries `creationTime`, `firstEventTimestamp`,
  `lastEventTimestamp`, `lastIngestionTime` and `storedBytes`.
- LogEvent: `PutLogEvents` (a batch of `timestamp` and `message`; `rejectedLogEventsInfo` for
  events too old, too new or past the retention), `GetLogEvents` (one stream, by time or by
  forward and backward tokens, up to 10,000 a page), `FilterLogEvents` (a group's streams,
  narrowed by names or a prefix, a time range and a filter pattern; each event with its
  `eventId` and `logStreamName`).
- Query (Logs Insights): `StartQuery` (log groups, start and end in seconds, `queryString`, and
  `queryLanguage`: `CWLI`, `SQL` or `PPL`), `GetQueryResults` (status, rows of `field` and
  `value`, statistics), `StopQuery`, `DescribeQueries`; `GetLogGroupFields` (the fields found in
  a group's events), `GetLogRecord` (every field of one event, by its `@ptr`).
- QueryDefinition: `PutQueryDefinition`, `DescribeQueryDefinitions`, `DeleteQueryDefinition`
  (saved queries; a `/` in the name makes folders in AWS's console).
- MetricFilter: `PutMetricFilter` (pattern and metric transformations: namespace, name, value,
  default value, dimensions, unit), `DescribeMetricFilters`, `DeleteMetricFilter`, and
  `TestMetricFilter` (a pattern against sample messages, with the values it extracts).
- SubscriptionFilter: `PutSubscriptionFilter` (pattern and a destination ARN: Lambda, Kinesis,
  Firehose or a destination), `DescribeSubscriptionFilters`, `DeleteSubscriptionFilter`.
- ResourcePolicy: `PutResourcePolicy`, `DescribeResourcePolicies`, `DeleteResourcePolicy` (who
  may write to the account's or a group's logs; the CDK adds one for some services).
- Transformer: `PutTransformer`, `GetTransformer`, `DeleteTransformer`, `TestTransformer`.
- DataProtectionPolicy: `Put`/`Get`/`DeleteDataProtectionPolicy` (masking).
- ExportTask: `CreateExportTask` (to S3), `DescribeExportTasks`, `CancelExportTask`.
- Production-only nouns, for completeness: deliveries and their sources and destinations,
  destinations and their policies, account policies, index policies and field indexes, anomaly
  detectors and anomalies, integrations (OpenSearch), import tasks, S3 table integrations,
  lookup tables, scheduled queries, syslog configurations, storage tier policy, bearer token
  authentication, KMS association, aggregate summaries.

Resource types: `AWS::Logs::LogGroup`, `AWS::Logs::LogStream`, `AWS::Logs::MetricFilter`,
`AWS::Logs::SubscriptionFilter` and `AWS::Logs::ResourcePolicy` are created;
`AWS::Logs::Destination` and `AWS::Logs::QueryDefinition` are not. So a stack's saved queries
won't appear, and a console must not promise them.

Nothing a console wants is not implemented. "Implemented" says nothing about how far Logs
Insights' query language, filter patterns, metric filters and subscription delivery go; that is
the probe's job.

### Console before iteration 2

Two pages, from `src/frontend/src/features/cloudwatchlogs/` and
`src/frontend/src/api/cloudwatchlogs/`:

- **Log groups** (`/cloudwatchlogs`): a table of name, retention, stored bytes and created time,
  from `DescribeLogGroups` (all pages), filtered by a name prefix as the person types; Create log
  group (a name and an optional retention, through `CreateLogGroup` then
  `PutRetentionPolicy`); Delete per row, confirmed.
- **A log group** (`/cloudwatchlogs/$group`, found by `DescribeLogGroups` with the name as its
  prefix): ARN, created, stored, and a retention select applied after a confirmation
  (`PutRetentionPolicy`, `DeleteRetentionPolicy`). Two tabs:
  - **Log streams:** a narrow table of stream name and last event time (`DescribeLogStreams`,
    newest event first, polled every 10 s), with Delete per row; choosing a stream shows its
    events beside it like `tail -f` (`GetLogEvents`: the newest 100, then the events after them
    every 3 s while the window is visible, and "Load older" pages), newest at the bottom.
  - **Search:** a filter pattern and a range (15 minutes, an hour, 24 hours, all time) over every
    stream (`FilterLogEvents`, 100 a page, "Load more"), each event with its stream's name.
  - **Write a log event:** one message, timestamped now, to a chosen stream or a new one
    (`CreateLogStream`, `PutLogEvents`).

Events show as plain lines (local time to the second, the stream in search results, the
message), in a box of fixed height. The Lambda console's test links to the function's group ("Open log group"), and
CloudFormation's stack resources link a log group to its page.

What's missing or awkward, measured against the use cases below:

- **Following a group:** the tail follows one stream only. Lambda starts a new stream for each
  execution environment, so after a redeploy or a cold start the person has to notice the new
  stream and pick it. Search doesn't follow at all. There is no "follow the whole group".
- **Reading an event:** every event is one plain line. JSON messages (structured logging, AWS
  Lambda Powertools, API Gateway access logs) aren't formatted or expandable, there's no copy,
  no ingestion time, and no way to tell where a multi-line event starts beyond the time stamp.
  Lambda's `START`, `END` and `REPORT` lines look the same as the function's own.
- **Searching:** relative ranges only; no end time, no absolute range, no stream filter (names
  or a prefix), no "show the events around this one" from a search result, and no help with the
  filter pattern syntax (`?A ?B`, `-term`, `{ $.level = "ERROR" }`, `%regex%`).
- **Streams:** the table is narrow and truncates names (Lambda's are like
  `2026/12/18/[$LATEST]3f1c…`), shows no first event or created time, and can't delete several
  at once. The chosen stream isn't in the URL, so a reload loses it and other consoles can link
  only to the group.
- **Log groups list:** a prefix filter only; Lambda groups are `/aws/lambda/<stack>-<fn>-<hash>`,
  so a substring (`logGroupNamePattern`) finds them faster. No count of metric filters, class,
  deletion protection or last activity; no selecting several to delete (resetting after a test
  run means deleting groups one by one).
- **What a stack set:** tags, KMS key, class, deletion protection, metric filters, subscription
  filters, resource policies and transformers aren't shown anywhere but the generic console.
  Deleting a protected group fails with only the error to explain it.
- **Seeding:** one message per write, timestamped now. No several events at once (one per line),
  no chosen timestamp (to test a time range, retention or a metric filter's period), no JSON
  helper.
- **Logs Insights:** nothing. `StartQuery` and `GetQueryResults` are the most counted operations
  after the basics, and AWS's console makes Logs Insights its own page.
- **Testing a pattern:** no way to try a filter pattern against sample lines (`TestMetricFilter`)
  before writing a metric or subscription filter.
- **Small things:** no copy buttons for the group name or ARN; no download of what's shown;
  `getLogGroup` lists every group under the name as a prefix to find one, which is slow when the
  name is a short prefix of many (`DescribeLogGroups` with `logGroupIdentifiers` takes it
  exactly).

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| GetQueryResults | 928 (Athena and CloudTrail Lake have one too) | 6,416 (also Athena's) |
| DescribeLogGroups | 658 | 5,240 |
| FilterLogEvents | 615 | 3,340 |
| CreateLogGroup | 483 | |
| PutLogEvents | 469 | 3,596 |
| DescribeLogStreams | 398 | |
| GetLogEvents | 395 | 4,008 |
| CreateLogStream | 386 | |
| StartQuery | 365 (CloudTrail Lake has one too) | 5,352 (also CloudTrail's) |
| DeleteLogGroup | 296 | |
| PutRetentionPolicy | 242 | |
| StopQuery | 134 | |
| PutSubscriptionFilter | 117 | |
| DescribeSubscriptionFilters | 111 | |
| DescribeMetricFilters | 103 | |
| PutMetricFilter | 82 | |
| DeleteLogStream | 71 | |
| StartLiveTail | 55 | |
| CreateExportTask | 51 | |

Counts are GitHub's estimates, with forks, vendored code and tests. `ListTagsForResourceCommand`
(5,000) is shared by dozens of services and says nothing here; the query operations' names are
shared with Athena and CloudTrail Lake, so their counts overstate Logs Insights.

- **AWS's SDK examples** (JavaScript v3, read from the code library page): actions for
  CreateLogGroup, DeleteLogGroup, DescribeLogGroups (with the paginator), PutSubscriptionFilter,
  DescribeSubscriptionFilters, DeleteSubscriptionFilter, StartQuery (`fields @timestamp,
  @message | sort @timestamp asc`, limit 10,000), GetQueryResults and StartLiveTail (handling
  `sessionStart` and `sessionUpdate` events). A "large query" scenario polls GetQueryResults
  every second until `Complete`, and splits the time range when a query hits 10,000 rows.
  [javascript_3_cloudwatch-logs_code_examples](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_cloudwatch-logs_code_examples.html)
- **The CDK:** `logs.LogGroup` (default retention two years; props for class, KMS key, data
  protection, field index policies, deletion protection); `LogStream`; `MetricFilter` and
  `logGroup.extractMetric`; `SubscriptionFilter` with Lambda, Kinesis or Firehose destinations
  from `aws-logs-destinations`; `QueryDefinition` (not created by this release); a
  `ResourcePolicy` made by `addToResourcePolicy` or the group's grants; transformers.
  `LogRetention` is a custom resource that sets retention on groups made outside the stack (such
  as Lambda's own), and AWS Emulator UI's Deploy page may strip it, leaving those groups without the
  retention the stack asked for.
  [aws_logs readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_logs-readme.html).
  From general knowledge (unverified): most log groups a person sees locally aren't in their
  stack at all: Lambda writes `/aws/lambda/<function>` on its first run (the Lambda console's
  test already relies on this), and API Gateway access logs, Step Functions and VPC flow logs
  write to groups the stack names.
- **Subscription delivery:** CloudWatch Logs sends a subscription's events gzipped and
  base64-encoded, under `awslogs.data` for a Lambda.
  [lambda-cloudwatch-filter](https://aws.amazon.com/premiumsupport/knowledge-center/lambda-cloudwatch-filter/)

Tiers:

- **Core:** DescribeLogGroups, DescribeLogStreams, GetLogEvents, FilterLogEvents, PutLogEvents,
  CreateLogGroup, CreateLogStream, DeleteLogGroup, DeleteLogStream, PutRetentionPolicy and
  DeleteRetentionPolicy. The top of every count; what reading a function's logs needs.
- **Common:** Logs Insights: StartQuery, GetQueryResults, StopQuery, DescribeQueries,
  GetLogGroupFields, GetLogRecord (counts inflated by other services, but in the SDK examples
  and AWS's console's headline feature); query definitions (saved queries); metric filters with
  TestMetricFilter, and subscription filters (what a stack sets, and what turns logs into alarms
  or into a Lambda's input); tags; deletion protection (it blocks a reset); resource policies
  (read-only is enough).
- **Rare or production-only:** StartLiveTail (55, and streaming, which calls refuse: polling
  FilterLogEvents gives the same experience locally); export and import tasks; deliveries,
  destinations, account policies, index policies and field indexes, anomaly detection,
  integrations, S3 table integrations, lookup tables, scheduled queries, syslog, storage tiers,
  bearer tokens, KMS association, data protection and transformers: cost, compliance and
  cross-account features with little meaning on a local instance. They stay reachable from the
  generic console.

### Use cases

For a person running the emulator locally, most frequent first:

1. Read what a function wrote after running it: open its group (often from the Lambda console),
   see the newest events across all streams, find the error or the printed value, read JSON
   events formatted, and see the `REPORT` line's duration and memory.
2. Follow a flow live: keep a group (or several, such as a function and the API in front of it)
   open while triggering a request, and watch new events arrive whichever stream they land in.
3. Search for something: an error, a request ID, a field value (`{ $.orderId = "42" }`), across a
   group's streams over a time range, then see the events around a match.
4. Ask a question of the logs with Logs Insights: count errors by minute, the slowest requests,
   fields parsed out of text, across groups; save a query to run again after each change.
5. Check what a stack configured on a group: retention, tags, class, KMS key, deletion
   protection, metric filters and subscription filters (where errors go, which metric an alarm
   watches), resource policies.
6. Test a metric or subscription filter: try a pattern against sample lines, write matching
   events (with chosen timestamps), then watch the metric in the CloudWatch console or the
   subscribed function's logs.
7. Seed test events: write several lines (plain or JSON) into a stream to exercise a parser, a
   search or a query.
8. Reset state: delete streams, delete groups (several at once, such as every group under
   `/aws/lambda/`), turning off deletion protection first when a stack set it.
9. Hand a group to other code: copy its name or ARN, or save what's shown to a file.

### How AWS presents it

Researched 2026-12-18 from the CloudWatch Logs user guide; items marked (unverified) come from
general knowledge of the console, not from a page read.

- **Navigation:** CloudWatch's left panel has Logs with Log groups (the guide now also says "Log
  Management"), Logs Insights and Live tail; "Favorites and recents" lets a person star a
  recently visited group.
  [Working with log groups](https://docs.aws.amazon.com/AmazonCloudWatch/latest/DeveloperGuide/ViewingLogData.html)
- **Log groups:** a list with a **Retention** column ("Never Expire"), which opens **Retention
  setting** ("Expire events after", Save); an **Actions** menu with Create log group. Create
  asks for a name (it can't change later); tags only through the API, per the guide. A group's
  page has its own **Actions** menu, with Create metric filter. Other columns, such as class, metric filters, contributor insights,
  data protection and KMS key, are (unverified).
- **A group's page:** a details section and tabs, of which **Metric filters** is confirmed; Log
  streams, Subscription filters, Tags, Data protection, Contributor Insights, Anomaly detection,
  Field indexes and Transformer are (unverified). A "Search all log streams" button opens the
  group's events across streams (unverified).
  [CreateMetricFilterProcedure](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CreateMetricFilterProcedure.html)
- **A stream's events:** a table where an arrow expands one event and a **Text** button shows
  every event as plain text; a search field takes a filter pattern; a date and time control
  offers **Absolute** or **Relative** ranges (minutes, hours, days, weeks) and switches between
  UTC and local time. Columns are timestamp and message (unverified).
- **Create metric filter:** Filter pattern; **Test pattern** against sample lines pasted into
  **Log event messages** (one per line); Next; a name; **Metric details**: namespace (or Create
  new), metric name, metric value (`1`, or a token such as `$size`), unit, up to three
  dimensions; Create metric filter. A Lambda, Kinesis or Firehose subscription filter has a
  similar wizard from the Actions menu (unverified).
- **Logs Insights:** **Select log group(s)**, a time range (5 to 30 minutes, 1, 3 or 12 hours,
  or custom), a query editor holding a default query that returns the 20 most recent events, a
  **Fields** menu of the fields found, **Run**; a histogram of matching events over the range;
  results with an arrow per row to see every field; **Save** with a name and an optional folder,
  and a **Queries** panel listing saved queries (Edit, Delete, Save as).
  [RunSampleQuery](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CWL_AnalyzeLogData_RunSampleQuery.html),
  [Saving queries](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CWL_Insights-Saving-Queries.html).
  Visualization and export tabs are (unverified).
- **Live tail:** **Select log groups** (up to 10), optionally streams by name or prefix when one
  group is chosen, **Add filter patterns** (case-sensitive; `?Error ?error`, `-INFO`, JSON
  selectors, `%regex%`), highlight terms in their own colours with an indicator beside matching
  events; **Apply filters** starts it, with a timer, events per second and the share shown when
  sampled. A click pauses the flow; an arrow expands an event, a magnifier opens it in a side
  panel; Stop. Sessions last up to three hours. It also starts from the log groups page and
  Logs Insights.
  [Live Tail](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CloudWatchLogs_LiveTail.html)
- **The CLI:** `aws logs tail <group>` reads every stream of a group from 10 minutes ago
  (`--since 5m`, `1h`, `2d` or a time), `--follow` keeps polling, `--format detailed` (time with
  milliseconds, stream, message), `short` or `json` (pretty-prints JSON messages),
  `--filter-pattern`, `--log-stream-names` or `--log-stream-name-prefix`.
  [logs tail](https://docs.aws.amazon.com/cli/latest/reference/logs/tail.html)

### How others present it

- **Google Cloud Logs Explorer:** a query pane with "Search all fields" and menus for resource,
  log name and severity; a Fields pane with counts per value (choosing one refines the query);
  a timeline coloured by severity with "Scroll to time" and "Zoom to time"; results with a time
  format choice, "Wrap lines" and summary chips; an expanded entry's field values offer "Show
  matching entries" and "Hide matching entries"; "Copy" as JSON or a link; "Jump to now";
  **Stream logs** follows new entries, and scrolling pauses it; Download as CSV or JSON (up to
  10,000). Worth taking: click a field value to filter by it; a severity-coloured histogram;
  scroll to pause a follow.
  [logs_viewer_v2](https://docs.cloud.google.com/logging/docs/view/logs_viewer_v2?no_redirect=true)
- **Azure Monitor Log Analytics, Simple mode:** a query built by clicking: pick a table, **Add**
  a filter on a column's values, **Search in table**, Aggregate (count, dcount, sum, avg, max,
  min), Show columns, Sort; "Time range" and "Show" (the latest 1,000 of the last 24 hours by
  default); switching to KQL mode fills the editor with the equivalent query. Worth taking: a
  point-and-click start that writes the query for the person (here, a Logs Insights query).
  [log-analytics-simple-mode](https://learn.microsoft.com/en-us/azure/azure-monitor/logs/log-analytics-simple-mode)
- **AWS Toolkit for Visual Studio:** groups, streams and events each in their own tab, each with
  a prefix filter, Refresh and Copy ARN; streams sort by any column (latest event first by
  default) and **Export Log Stream** saves one to a text file; events oldest first, a click
  toggles wrapping, a case-sensitive content filter and a calendar for a time range, combined.
  [cloudwatch-log-overview](https://docs.aws.amazon.com/toolkit-for-visual-studio/latest/user-guide/cloudwatch-log-overview.html)
- **AWS Toolkit for JetBrains:** **Show Logs Around** an event (one, five or ten minutes either
  side); **Filter logstream** searches the whole stream; **Tail logs**; **Wrap logs**; export to
  a file or the editor. Worth taking: the events around a match.
  [working-CloudWatch-log-events](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/working-CloudWatch-log-events.html)
- **AWS Toolkit for VS Code:** **Search Log Group** in three steps (group, a time filter, a
  pattern); results in an editor tab with **Search by date…**, **Search by Pattern…** and
  **Save Log to File**.
  [cloud-watch-search](https://docs.aws.amazon.com/en_us/toolkit-for-vscode/latest/userguide/cloud-watch-search.html)
- **LocalStack:** its resource browser creates groups and streams, filters a stream's events by
  a pattern (Apply), and deletes several selected with **Remove Selected**. Its own emulation
  implements 55 of 118 operations, Insights queries included, and not `StartLiveTail`; metric
  filters support "simple json-property filter" only. Worth taking: selecting several to delete.
  [LocalStack logs](https://docs.localstack.cloud/aws/services/logs)
- **awslogs (command line):** `awslogs get GROUP ALL --watch` merges every stream of a group in
  time order and follows it; `--start 2h ago`; `--filter-pattern`; `--query` picks fields out of
  JSON lines; coloured output; works with a custom endpoint. Worth taking: a group's streams
  merged and followed, with relative times.
  [awslogs README](https://raw.githubusercontent.com/jorgebastida/awslogs/master/README.rst)
- **Dozzle (Docker's logs in a browser):** live viewing first, regex search, SQL queries over
  logs, split screen for several containers. Worth taking: several sources side by side or
  merged while following.
  [dozzle README](https://raw.githubusercontent.com/amir20/dozzle/master/README.md)

Not confirmed from docs: AWS's log groups columns beyond Retention, a group page's tabs beyond
Metric filters, the subscription filter wizard, Logs Insights' visualization tab.

Ideas ranked for a person running the emulator locally:

1. Follow a whole group, not one stream: every stream merged in time order, polled
   (`FilterLogEvents` with a start time, or `aws logs tail --follow`'s approach), with the
   stream as a short label, a filter pattern, pause by scrolling up (GCP) and highlight terms
   (AWS Live Tail). Possibly several groups at once (Live Tail, Dozzle). Removes the need to
   pick Lambda's newest stream.
2. Events as rows that expand: JSON pretty-printed with its fields; copy the message; Lambda's
   `START`/`END`/`REPORT` lines dimmed or summarised; a Text toggle for the plain look (AWS,
   `--format json`, GCP).
3. Search with absolute or relative times and a stream filter; from a match, "show around"
   (JetBrains); click a JSON field's value to add `{ $.field = "value" }` to the pattern (GCP);
   a short pattern-syntax help beside the box.
4. Logs Insights: choose groups, a range, a query (prefilled with the 20 most recent events), a
   fields list from `GetLogGroupFields`, results as a table with each row expandable
   (`GetLogRecord`), a status while it runs, saved queries (AWS); depends on the probe showing
   how much of the query language the release runs.
5. A group's settings in one place: retention, tags, class, KMS key, deletion protection (with
   a toggle, since it blocks a reset), metric filters and subscription filters with their
   destinations linked to the Lambda, Kinesis or CloudWatch consoles (AWS's tabs).
6. Test a pattern against sample lines (`TestMetricFilter`), as AWS's metric filter wizard does,
   usable from search, metric filters and subscription filters.
7. Reset: select several groups or streams to delete (LocalStack, AWS); find groups by a
   substring (`logGroupNamePattern`) as well as a prefix.
8. Seed: write several events at once, one per line, with a chosen time; download what's shown
   as text or JSON (Visual Studio, VS Code, GCP).
9. Small things: copy name and ARN (Visual Studio); the chosen stream and search in the URL, so
   other consoles can link to them; a time zone switch between local and UTC (AWS).

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **Groups and streams** as AWS: errors for duplicates, bad names and missing groups; prefix or
  substring pattern (not both); paging; ListLogGroups; retention (only AWS's values); tags at
  create and through TagResource; deletion protection blocks DeleteLogGroup until turned off.
- **PutLogEvents** refuses an out-of-order batch, and reports too-old, too-new and expired
  (past the retention) events in `rejectedLogEventsInfo`; no sequence token needed.
- **GetLogEvents** pages with forward and backward tokens that repeat at either end (what the
  console's tail relies on); FilterLogEvents runs every pattern tried: terms, quoted phrases,
  `?A ?B`, JSON selectors (`$.level`, `$.latency > 100`) and `%regex%`, across streams in time
  order, with `limit` and `nextToken`.
- **Logs Insights works:** StartQuery, GetQueryResults (Scheduled or Running, then Complete),
  `fields`, `filter`, `stats … by bin()`, `parse`, `sort`, `limit`; `@ptr` and GetLogRecord;
  `MalformedQueryException` at StartQuery; DescribeQueries; saved query definitions.
  GetLogGroupFields lists `@timestamp`, `@message` and the JSON fields with percentages.
- **Metric filters:** TestMetricFilter matches JSON and space-delimited patterns with extracted
  values; PutMetricFilter, DescribeMetricFilters and the group's `metricFilterCount` work.
- **Subscription filters** to Kinesis need a role and a reachable stream; not delivered here.
  The probe's Lambda function couldn't be made (no zip tool), so Lambda's own logs weren't seen.

What the probe should look for, from the model and AWS's docs:

- `DescribeLogGroups`: both ARNs, `storedBytes` and `metricFilterCount` that follow what was
  written, `logGroupClass`, `deletionProtectionEnabled`; `logGroupNamePattern` as a
  case-insensitive substring; prefix and pattern together refused; paging with `limit`.
- `PutRetentionPolicy` refusing values outside the allowed list; whether retention is enforced
  (`expiredLogEventEndIndex` on old events; older events deleted later).
- Tags through `TagResource` on `logGroupArn`, and the same tags from the deprecated
  `ListTagsLogGroup`.
- `PutLogEvents`: `rejectedLogEventsInfo` for events older than 14 days or more than 2 hours
  ahead; an unordered batch accepted or refused; an empty batch refused; a missing stream
  refused (no stream created); `sequenceToken` not needed.
- `DescribeLogStreams`: `firstEventTimestamp`, `lastEventTimestamp`, `lastIngestionTime` set;
  ordering by `LastEventTime`; a prefix with that ordering refused; paging.
- `GetLogEvents`' tokens: at the end, no events and the same forward token, and later events
  arriving under it; at the start, no events and the same backward token. Today's tail and
  "Load older" depend on both.
- `FilterLogEvents`: each pattern kind (terms, quoted phrases, `?`, `-`, JSON selectors with
  `=` and `>`, `%regex%`), case sensitivity, stream names and prefix, start and end, paging,
  `eventId`, order across streams.
- Logs Insights: status from `Scheduled` or `Running` to `Complete`; `fields`, `sort`, `limit`,
  `filter`, `stats … by bin()`, `parse`, `display`; `@ptr` and `GetLogRecord`; statistics;
  `MalformedQueryException`; `DescribeQueries`, `StopQuery`; SQL and PPL accepted or not;
  `GetLogGroupFields`. These are the most likely to be thin.
- Query definitions: put, update by ID, describe by name prefix, delete.
- `TestMetricFilter` with JSON and space-delimited patterns and `extractedValues`; a metric
  filter actually publishing to CloudWatch (`ListMetrics`, `GetMetricStatistics`).
- A subscription filter delivering to Kinesis (gzipped, base64, `DATA_MESSAGE`, only matching
  events), and AWS's limit of two filters per group.
- Lambda's own group: `/aws/lambda/<name>` created on the first invoke, the stream name's form,
  `START`, `END` and `REPORT` lines.
- `StartLiveTail` through the CLI (host prefix injection off): implemented as an event stream or
  not. AWS Emulator UI's calls refuse it either way, so this only tells whether an engine method could
  use it.
- Deletion protection blocking `DeleteLogGroup`, and its error's name.
- Errors by name: `ResourceAlreadyExistsException`, `ResourceNotFoundException`,
  `InvalidParameterException`, `LimitExceededException`.

The probe script, to run (then run again on a new release):

```sh
#!/usr/bin/env bash
# Probes CloudWatch Logs on a throwaway emulator: the core and common
# operations in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-cloudwatchlogs.sh
set -uo pipefail

g=/probe/app
tmp="$(mktemp -d)"
logs() { aws logs "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
now_ms() { echo $(($(date +%s) * 1000)); }

step "CreateLogGroup with tags; again with the same name"
logs create-log-group --log-group-name "$g" --tags env=dev,team=probe
logs create-log-group --log-group-name "$g"
check "the second fails with ResourceAlreadyExistsException"
logs create-log-group --log-group-name /probe/ia --log-group-class INFREQUENT_ACCESS
logs create-log-group --log-group-name 'bad:name'
check "a name with ':' fails with InvalidParameterException"

step "DescribeLogGroups: prefix, pattern, members"
logs describe-log-groups --log-group-name-prefix /probe/
check "arn ends in ':*', logGroupArn doesn't; creationTime in ms; storedBytes,"
check "metricFilterCount 0, logGroupClass STANDARD and INFREQUENT_ACCESS, deletionProtectionEnabled"
logs describe-log-groups --log-group-name-pattern app --query 'logGroups[].logGroupName'
check "a pattern matches anywhere in the name, case-insensitive (AWS); only /probe/app"
logs describe-log-groups --log-group-name-prefix /probe/ --log-group-name-pattern app
check "prefix and pattern together: AWS fails with InvalidParameterException"

step "DescribeLogGroups paging: limit 2 of 5"
for i in 1 2 3; do logs create-log-group --log-group-name "/probe/page/$i" >/dev/null; done
page="$(aws logs describe-log-groups --log-group-name-prefix /probe/ --limit 2 --no-paginate --output json)"
echo "$page" | jq '{names: [.logGroups[].logGroupName], nextToken}'
token="$(echo "$page" | jq -r '.nextToken // empty')"
if [ -n "$token" ]; then
  aws logs describe-log-groups --log-group-name-prefix /probe/ --limit 2 --next-token "$token" \
    --no-paginate --output json | jq '[.logGroups[].logGroupName]'
else
  check "no nextToken at limit 2 of 5"
fi

step "ListLogGroups (the newer list, summaries only)"
logs list-log-groups --log-group-name-pattern probe
check "logGroupName, logGroupArn, logGroupClass for each group"

step "PutRetentionPolicy: an invalid value, a valid one, then DeleteRetentionPolicy"
logs put-retention-policy --log-group-name "$g" --retention-in-days 2
check "2 isn't an allowed value: InvalidParameterException"
logs put-retention-policy --log-group-name "$g" --retention-in-days 7
aws logs describe-log-groups --log-group-name-prefix "$g" --output json | jq '.logGroups[0].retentionInDays'
logs delete-retention-policy --log-group-name "$g"
aws logs describe-log-groups --log-group-name-prefix "$g" --output json | jq '.logGroups[0].retentionInDays'
check "7, then null (never expire)"

step "Tags through TagResource and ListTagsForResource on the group's ARN (without ':*')"
arn="$(aws logs describe-log-groups --log-group-name-prefix "$g" --output json | jq -r '.logGroups[0].logGroupArn')"
echo "$arn"
logs list-tags-for-resource --resource-arn "$arn"
check "env=dev and team=probe, set at CreateLogGroup"
logs tag-resource --resource-arn "$arn" --tags owner=probe
logs untag-resource --resource-arn "$arn" --tag-keys team
logs list-tags-for-resource --resource-arn "$arn"
logs list-tags-log-group --log-group-name "$g"
check "the deprecated ListTagsLogGroup returns the same tags"

step "CreateLogStream; again; a stream in a group that doesn't exist"
logs create-log-stream --log-group-name "$g" --log-stream-name app-1
logs create-log-stream --log-group-name "$g" --log-stream-name app-1
check "ResourceAlreadyExistsException"
logs create-log-stream --log-group-name /probe/missing --log-stream-name x
check "ResourceNotFoundException"
logs create-log-stream --log-group-name "$g" --log-stream-name app-2

step "PutLogEvents: plain text, JSON, several in one batch"
t="$(now_ms)"
events="$(jq -nc --argjson t "$t" '[
  {timestamp: ($t - 5000), message: "INFO starting probe"},
  {timestamp: ($t - 4000), message: "{\"level\":\"ERROR\",\"msg\":\"timed out\",\"latency\":1200}"},
  {timestamp: ($t - 3000), message: "ERROR 404 not found"},
  {timestamp: ($t - 2000), message: "{\"level\":\"INFO\",\"msg\":\"ok\",\"latency\":30}"},
  {timestamp: ($t - 1000), message: "WARN multi\nline message"}
]')"
logs put-log-events --log-group-name "$g" --log-stream-name app-1 --log-events "$events"
check "nextSequenceToken may be present; no rejectedLogEventsInfo"
logs put-log-events --log-group-name "$g" --log-stream-name app-2 \
  --log-events "[{\"timestamp\": $t, \"message\": \"ERROR from stream two\"}]"
check "sequenceToken is not needed (AWS ignores it since 2023)"

step "PutLogEvents: out of order, too old, too new, empty, missing stream"
logs put-log-events --log-group-name "$g" --log-stream-name app-2 --log-events \
  "[{\"timestamp\": $t, \"message\": \"b\"}, {\"timestamp\": $((t - 60000)), \"message\": \"a\"}]"
check "AWS documents that events in a batch must be in chronological order: rejected or accepted?"
logs put-log-events --log-group-name "$g" --log-stream-name app-2 --log-events \
  "[{\"timestamp\": $((t - 15 * 86400000)), \"message\": \"too old\"}, {\"timestamp\": $t, \"message\": \"fine\"}]"
check "rejectedLogEventsInfo.tooOldLogEventEndIndex 0 (older than 14 days)"
logs put-log-events --log-group-name "$g" --log-stream-name app-2 --log-events \
  "[{\"timestamp\": $t, \"message\": \"fine\"}, {\"timestamp\": $((t + 3 * 3600000)), \"message\": \"too new\"}]"
check "rejectedLogEventsInfo.tooNewLogEventStartIndex 1 (more than 2 hours ahead)"
logs put-log-events --log-group-name "$g" --log-stream-name app-2 --log-events "[]"
check "an empty batch: InvalidParameterException"
logs put-log-events --log-group-name "$g" --log-stream-name nope --log-events \
  "[{\"timestamp\": $t, \"message\": \"x\"}]"
check "a missing stream: ResourceNotFoundException (no stream is created)"

step "DescribeLogStreams: order, prefix, members"
logs describe-log-streams --log-group-name "$g" --order-by LastEventTime --descending
check "firstEventTimestamp, lastEventTimestamp, lastIngestionTime set after events; arn;"
check "storedBytes 0 (deprecated on AWS); the stream written last first"
logs describe-log-streams --log-group-name "$g" --log-stream-name-prefix app-
logs describe-log-streams --log-group-name "$g" --log-stream-name-prefix app- --order-by LastEventTime
check "prefix with orderBy LastEventTime: AWS fails with InvalidParameterException"
for i in $(seq 3 7); do logs create-log-stream --log-group-name "$g" --log-stream-name "app-$i" >/dev/null; done
page="$(aws logs describe-log-streams --log-group-name "$g" --limit 2 --no-paginate --output json)"
echo "$page" | jq '{names: [.logStreams[].logStreamName], nextToken}'
[ "$(echo "$page" | jq -r '.nextToken // empty')" != "" ] || check "no nextToken at limit 2 of 7"

step "DescribeLogGroups after events: storedBytes"
aws logs describe-log-groups --log-group-name-prefix "$g" --output json | jq '.logGroups[0].storedBytes'
check "storedBytes grows (AWS updates it with a delay of up to hours)"

step "GetLogEvents: newest page, from the head, tokens at both ends"
logs get-log-events --log-group-name "$g" --log-stream-name app-1 --limit 2 --no-start-from-head
check "the 2 newest events, oldest first; nextForwardToken f/..., nextBackwardToken b/..."
out="$(aws logs get-log-events --log-group-name "$g" --log-stream-name app-1 --start-from-head --output json)"
echo "$out" | jq '{messages: [.events[].message], f: .nextForwardToken, b: .nextBackwardToken}'
fwd="$(echo "$out" | jq -r .nextForwardToken)"
again="$(aws logs get-log-events --log-group-name "$g" --log-stream-name app-1 --next-token "$fwd" --output json)"
echo "$again" | jq '{count: (.events | length), sameToken: (.nextForwardToken == "'"$fwd"'")}'
check "at the end: no events and the same forward token (the console's tail relies on it)"
back="$(echo "$out" | jq -r .nextBackwardToken)"
aws logs get-log-events --log-group-name "$g" --log-stream-name app-1 --next-token "$back" --output json |
  jq '{count: (.events | length), sameToken: (.nextBackwardToken == "'"$back"'")}'
check "at the start: no events and the same backward token (the console's Load older relies on it)"
logs put-log-events --log-group-name "$g" --log-stream-name app-1 \
  --log-events "[{\"timestamp\": $(now_ms), \"message\": \"later event\"}]" >/dev/null
aws logs get-log-events --log-group-name "$g" --log-stream-name app-1 --next-token "$fwd" --output json |
  jq '[.events[].message]'
check "the old forward token now returns 'later event'"
logs get-log-events --log-group-name "$g" --log-stream-name app-1 --start-time $((t - 3500)) --end-time $((t - 1500))
check "only the two events between start and end"

step "FilterLogEvents: patterns across streams"
for p in '' 'ERROR' '"not found"' '?WARN ?404' '-INFO' '{ $.level = "ERROR" }' '{ $.latency > 100 }' '%tim.d out%'; do
  printf -- '-- pattern [%s]: ' "$p"
  aws logs filter-log-events --log-group-name "$g" --filter-pattern "$p" --output json 2>&1 |
    jq -c '[.events[]? | .message]' 2>/dev/null || echo "(error)"
done
check "terms are case-sensitive; ?A ?B is OR; -INFO excludes; JSON selectors match only JSON;"
check "a %regex% term matches (AWS since 2023)"
logs filter-log-events --log-group-name "$g" --log-stream-name-prefix app-2 --query 'events[].[logStreamName,message]'
logs filter-log-events --log-group-name "$g" --log-stream-names app-1 app-2 --query 'searchedLogStreams'
check "searchedLogStreams is deprecated on AWS and may be empty"
logs filter-log-events --log-group-name "$g" --start-time $((t - 3500)) --end-time $((t - 1500)) --query 'events[].message'
page="$(aws logs filter-log-events --log-group-name "$g" --limit 2 --no-paginate --output json)"
echo "$page" | jq '{messages: [.events[].message], nextToken, ids: [.events[].eventId]}'
check "limit 2 with a nextToken; eventId on every event; events in time order across streams"

step "GetLogGroupFields"
logs get-log-group-fields --log-group-name "$g"
check "@timestamp, @message, @logStream, @log and JSON fields (level, msg, latency), with percent"

step "Logs Insights: StartQuery, poll GetQueryResults, DescribeQueries"
q="$(aws logs start-query --log-group-names "$g" --start-time $(((t - 3600000) / 1000)) \
  --end-time $(($(date +%s) + 60)) \
  --query-string 'fields @timestamp, @message, @logStream, @ptr | sort @timestamp desc | limit 20' \
  --output json | jq -r .queryId)"
echo "query: $q"
for i in $(seq 1 10); do
  status="$(aws logs get-query-results --query-id "$q" --output json | jq -r .status)"
  echo "status: $status"
  case "$status" in Complete | Failed | Cancelled | Timeout | Unknown) break ;; esac
  sleep 1
done
check "Scheduled or Running, then Complete within a few seconds"
logs get-query-results --query-id "$q" --query '{statistics: statistics, first: results[0]}'
check "each row a list of {field, value}; @ptr present; statistics recordsMatched and recordsScanned"
ptr="$(aws logs get-query-results --query-id "$q" --output json |
  jq -r '.results[0][] | select(.field == "@ptr") | .value')"
logs get-log-record --log-record-pointer "$ptr"
check "GetLogRecord returns every field of that event, @message included"
q2="$(aws logs start-query --log-group-names "$g" --start-time $(((t - 3600000) / 1000)) \
  --end-time $(($(date +%s) + 60)) \
  --query-string 'filter level = "ERROR" or @message like /ERROR/ | stats count(*) as n by bin(1m)' \
  --output json | jq -r .queryId)"
sleep 3
logs get-query-results --query-id "$q2" --query '{status: status, results: results}'
check "filter, stats and bin work, not only fields and sort"
q3="$(aws logs start-query --log-group-names "$g" --start-time $(((t - 3600000) / 1000)) \
  --end-time $(($(date +%s) + 60)) --query-string 'parse @message "* *" as lvl, rest | display lvl, rest' \
  --output json | jq -r .queryId)"
sleep 3
logs get-query-results --query-id "$q3" --query '{status: status, first: results[0]}'
check "parse and display work"
logs start-query --log-group-names "$g" --start-time 0 --end-time 1 --query-string 'not a query |||'
check "a malformed query: MalformedQueryException at StartQuery"
logs describe-queries --log-group-name "$g"
check "the queries above, each with status, queryString, createTime"
q4="$(aws logs start-query --log-group-names "$g" --start-time 0 --end-time $(($(date +%s) + 60)) \
  --query-string 'fields @message' --output json | jq -r .queryId)"
logs stop-query --query-id "$q4"
check "success: true, or an error if it had already completed"
logs start-query --query-language SQL --start-time 0 --end-time $(($(date +%s) + 60)) \
  --query-string "SELECT \`@message\` FROM \`$g\` LIMIT 5"
check "SQL and PPL query languages: accepted or refused?"

step "Query definitions (saved queries)"
id="$(aws logs put-query-definition --name probe/errors --log-group-names "$g" \
  --query-string 'fields @timestamp, @message | filter @message like /ERROR/' --output json |
  jq -r .queryDefinitionId)"
logs describe-query-definitions --query-definition-name-prefix probe/
logs put-query-definition --query-definition-id "$id" --name probe/errors \
  --query-string 'fields @message | limit 5' >/dev/null
logs describe-query-definitions --query-definition-name-prefix probe/ --query 'queryDefinitions[].queryString'
logs delete-query-definition --query-definition-id "$id"
logs describe-query-definitions --query-definition-name-prefix probe/

step "TestMetricFilter, PutMetricFilter, DescribeMetricFilters"
logs test-metric-filter --filter-pattern '{ $.latency > 100 }' \
  --log-event-messages '{"latency": 1200}' '{"latency": 30}' 'plain text'
check "matches only the first, with extractedValues"
logs test-metric-filter --filter-pattern '[level, code=404, ...]' --log-event-messages 'ERROR 404 not found' 'ERROR 500 oops'
check "space-delimited pattern: matches the first, extractedValues \$level and \$code"
logs put-metric-filter --log-group-name "$g" --filter-name slow --filter-pattern '{ $.latency > 100 }' \
  --metric-transformations metricName=SlowRequests,metricNamespace=Probe,metricValue=1,defaultValue=0
logs put-metric-filter --log-group-name "$g" --filter-name latency --filter-pattern '{ $.latency = * }' \
  --metric-transformations metricName=Latency,metricNamespace=Probe,metricValue='$.latency',unit=Milliseconds
logs describe-metric-filters --log-group-name "$g"
aws logs describe-log-groups --log-group-name-prefix "$g" --output json | jq '.logGroups[0].metricFilterCount'
check "metricFilterCount 2"
logs put-log-events --log-group-name "$g" --log-stream-name app-1 --log-events \
  "[{\"timestamp\": $(now_ms), \"message\": \"{\\\"latency\\\": 900}\"}]" >/dev/null
sleep 5
aws cloudwatch list-metrics --namespace Probe --output json 2>&1
check "does the release emit the metrics to CloudWatch (SlowRequests, Latency)?"
aws cloudwatch get-metric-statistics --namespace Probe --metric-name SlowRequests --statistics Sum \
  --start-time "$(date -u -d '-10 min' +%FT%TZ)" --end-time "$(date -u -d '+5 min' +%FT%TZ)" --period 60 2>&1

step "Subscription filter to a Kinesis stream, then read what it delivered"
aws kinesis create-stream --stream-name probe-logs --shard-count 1 2>&1
sleep 2
karn="$(aws kinesis describe-stream-summary --stream-name probe-logs --output json | jq -r .StreamDescriptionSummary.StreamARN)"
logs put-subscription-filter --log-group-name "$g" --filter-name to-kinesis --filter-pattern ERROR \
  --destination-arn "$karn" --role-arn arn:aws:iam::000000000000:role/probe-cwl
logs describe-subscription-filters --log-group-name "$g"
logs put-log-events --log-group-name "$g" --log-stream-name app-1 --log-events \
  "[{\"timestamp\": $(now_ms), \"message\": \"ERROR delivered to kinesis\"}]" >/dev/null
sleep 5
it="$(aws kinesis get-shard-iterator --stream-name probe-logs --shard-id shardId-000000000000 \
  --shard-iterator-type TRIM_HORIZON --output json | jq -r .ShardIterator)"
aws kinesis get-records --shard-iterator "$it" --output json |
  jq -r '.Records[].Data' | while read -r d; do echo "$d" | base64 -d | gunzip 2>/dev/null; echo; done
check "a gzipped, base64 record with messageType DATA_MESSAGE, logGroup, logStream,"
check "subscriptionFilters and logEvents (only the ERROR event); or nothing if not delivered"
logs put-subscription-filter --log-group-name "$g" --filter-name second --filter-pattern '' --destination-arn "$karn"
logs put-subscription-filter --log-group-name "$g" --filter-name third --filter-pattern '' --destination-arn "$karn"
check "the third filter on one group: AWS fails with LimitExceededException (2 per group)"
logs delete-subscription-filter --log-group-name "$g" --filter-name second
logs delete-subscription-filter --log-group-name "$g" --filter-name to-kinesis

step "Lambda's own logs: a function writes /aws/lambda/<name>"
cat >"$tmp/index.py" <<'PY'
import json
def handler(event, context):
    print("Received event: " + json.dumps(event))
    print(json.dumps({"level": "INFO", "msg": "structured"}))
    return {"ok": True}
PY
(cd "$tmp" && zip -q fn.zip index.py)
aws iam create-role --role-name probe-fn-role --assume-role-policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  >/dev/null 2>&1
aws iam attach-role-policy --role-name probe-fn-role \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole 2>&1
aws lambda create-function --function-name probe-fn --runtime python3.12 --handler index.handler \
  --role arn:aws:iam::000000000000:role/probe-fn-role --zip-file "fileb://$tmp/fn.zip" >/dev/null 2>&1
sleep 2
aws lambda invoke --function-name probe-fn --payload '{"hello":"world"}' \
  --cli-binary-format raw-in-base64-out "$tmp/out.json" >/dev/null 2>&1
sleep 3
logs describe-log-streams --log-group-name /aws/lambda/probe-fn --query 'logStreams[].logStreamName'
check "a stream named like 2026/12/18/[\$LATEST]<hex>"
logs filter-log-events --log-group-name /aws/lambda/probe-fn --query 'events[].message'
check "START RequestId, the two printed lines, END, REPORT (Duration, Billed, Memory)"

step "Live Tail (an event stream; AWS Emulator UI's calls refuse streaming operations)"
AWS_DISABLE_HOST_PREFIX_INJECTION=true timeout 8 aws logs start-live-tail \
  --log-group-identifiers "$arn" --mode print-only >"$tmp/tail.txt" 2>&1 &
sleep 3
logs put-log-events --log-group-name "$g" --log-stream-name app-1 --log-events \
  "[{\"timestamp\": $(now_ms), \"message\": \"live tail line\"}]" >/dev/null
wait
cat "$tmp/tail.txt"
check "the session starts and prints 'live tail line', or an error (and which)"

step "Deletion protection blocks DeleteLogGroup"
logs put-log-group-deletion-protection --log-group-identifier "$g" --deletion-protection-enabled
logs delete-log-group --log-group-name "$g"
check "AWS refuses the delete while protection is on (error name?)"
logs put-log-group-deletion-protection --log-group-identifier "$g" --no-deletion-protection-enabled

step "Retention enforced? Events older than the retention"
logs put-retention-policy --log-group-name /probe/ia --retention-in-days 1
logs create-log-stream --log-group-name /probe/ia --log-stream-name old
logs put-log-events --log-group-name /probe/ia --log-stream-name old --log-events \
  "[{\"timestamp\": $(($(now_ms) - 2 * 86400000)), \"message\": \"two days old\"}]"
check "rejectedLogEventsInfo.expiredLogEventEndIndex 0 (older than the group's retention)"

step "DeleteLogStream, DeleteLogGroup, then use them"
logs delete-log-stream --log-group-name "$g" --log-stream-name app-2
logs get-log-events --log-group-name "$g" --log-stream-name app-2
check "ResourceNotFoundException"
for name in $(aws logs describe-log-groups --log-group-name-prefix /probe --output json | jq -r '.logGroups[].logGroupName'); do
  logs delete-log-group --log-group-name "$name"
done
logs delete-log-group --log-group-name /aws/lambda/probe-fn
logs describe-log-groups --log-group-name-prefix /probe
logs describe-metric-filters --log-group-name "$g"
check "no groups left; the group's metric filters went with it (ResourceNotFoundException or empty)"
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** DescribeLogGroups (prefix or substring), CreateLogGroup, DeleteLogGroup (Log groups);
  DescribeLogStreams, GetLogEvents, FilterLogEvents, PutLogEvents (a group's page).
- **Common:** StartQuery, GetQueryResults, GetLogGroupFields, GetLogRecord (Insights);
  PutRetentionPolicy, DeleteRetentionPolicy, TagResource, UntagResource, ListTagsForResource,
  PutLogGroupDeletionProtection, DescribeMetricFilters, TestMetricFilter (Settings).
- **Left out:** subscription filters (not delivered here), Live Tail (a streaming operation the
  engine refuses), saved query definitions, data protection, anomaly detection, exports (rare
  locally or not usable). All stay in the generic console.

### Workflows

- Follow a whole group: every stream merged in time order, polled with FilterLogEvents from the
  last event's time, the stream as a short label, a filter pattern, paused while scrolled up.
- Read events: rows that expand JSON, copy the message, Lambda's START/END/REPORT dimmed.
- Search: a pattern, a relative or absolute range, a stream; pattern help beside the box.
- Query with Insights: a query prefilled with the 20 newest events, the group's fields to click
  in, results as a table, a row's full record; the status while it runs.
- Settings: retention, tags, deletion protection (a switch, since it blocks reset), metric
  filters with Test pattern against sample lines.
- Reset: find groups by a substring, pick several and delete them.

### Layouts

A. **Tabs on a group's page (recommended).** `/cloudwatchlogs` and `/cloudwatchlogs/$group` with
   tabs Live, Streams, Search, Insights, Settings; Write a log event stays in the header. Resembles
   SQS's queue page and CloudTrail's event history.

```
CloudWatch Logs / /aws/lambda/orders                    [Write event] [Delete]
[Live] [Streams] [Search] [Insights] [Settings]
  pattern [ERROR      ]  ● following            stream  message
  11:56:04  2026/12/19/[$LATEST]ab12  ▸ {"level":"ERROR","msg":"timed out"}
  11:56:05  2026/12/19/[$LATEST]ab12    REPORT Duration: 12 ms …   (dimmed)
```

B. **Keep one page with Log streams and Search** and add Insights and Settings below. Long; the
   whole-group follow has no natural place.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term;
`@aws-sdk/client-cloudwatch-logs` was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/cloudwatchlogs/group-events.ts`: events from every stream merged in time order (each
  once, the newest kept), short stream labels, Lambda's own lines told apart, Insights results as a
  table, the default query and ranges.
- `api/cloudwatchlogs`: StartQuery, GetQueryResults, GetLogGroupFields, GetLogRecord, tags,
  PutLogGroupDeletionProtection, DescribeMetricFilters, TestMetricFilter; the group list searches
  by substring (`logGroupNamePattern`).
- `log-group-page.tsx`: tabs Live (`live-tail.tsx`: the whole group followed from five minutes
  back, a pattern, Lambda's lines dimmed), Log streams, Search, Insights (`insights.tsx`: a query,
  the group's fields to add, a range, results polled while running, a row's record), Settings
  (`group-settings.tsx`: deletion protection, tags, metric filters, a pattern tester).
- Tests: `test/cloudwatchlogs-group-events.test.ts`, `cloudwatchlogs-map.test.ts`. Smoke: see the
  written event on Live, find it with Insights, test a pattern.

Left for the next iteration:

- Picking several groups or streams to delete; JSON events as expandable rows; absolute search
  ranges and "show around"; saved queries.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
