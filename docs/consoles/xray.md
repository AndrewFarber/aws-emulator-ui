# X-Ray console (`xray`)

Status: done (iteration 3)
Release: 1.0.1296 · Category: Developer Tools · Custom console: Traces (`/xray/traces`: the segment
destination, editable; recent traces filtered by a group, a filter expression and a time range,
with services in the range; "Send a test trace"), a trace (`/xray/traces/$trace`: its timeline, the
selected segment's panel by kind, and its service map), Groups (`/xray/groups`) and Sampling
rules (`/xray/sampling-rules`)

## Research

### Model

38 operations, all 38 implemented. The model binds no model resources. The nouns that matter
for a console:

- Traces: `PutTraceSegments`, `GetTraceSummaries`, `BatchGetTraces`, `GetTraceGraph`
- The service map across traces: `GetServiceGraph`, `GetTimeSeriesServiceStatistics`
- Group: `CreateGroup`, `GetGroup`, `GetGroups`, `UpdateGroup`, `DeleteGroup`. A group is a
  name and a filter expression, with `InsightsConfiguration` (insights and notifications on or
  off) and tags
- SamplingRule: `CreateSamplingRule`, `GetSamplingRules`, `UpdateSamplingRule`,
  `DeleteSamplingRule`, plus `GetSamplingTargets` (called by SDKs, not people) and
  `GetSamplingStatisticSummaries` (what each rule matched and sampled)
- Where segments go: `GetTraceSegmentDestination`, `UpdateTraceSegmentDestination` (`XRay`,
  `CloudWatchLogs` or `Composite`), and `GetIndexingRules`, `UpdateIndexingRule`
- Tags on groups and sampling rules: `TagResource`, `UntagResource`, `ListTagsForResource`
- Rarer: insights (`GetInsight`, `GetInsightSummaries`, `GetInsightEvents`,
  `GetInsightImpactGraph`), `Get/PutEncryptionConfig`, resource policies, Transaction Search's
  trace retrieval (`StartTraceRetrieval`, `ListRetrievedTraces`, `GetRetrievedTracesGraph`,
  `CancelTraceRetrieval`), and `PutTelemetryRecords` (the daemon's own health)

`GetTraceSummaries` takes `TimeRangeType` (`TraceId`, `Event` or `Service`), `Sampling` and a
`FilterExpression`; each summary carries much more than the console shows today:
`Annotations`, `Users`, `ServiceIds`, `EntryPoint`, `ResourceARNs`, `IsPartial`, and the
fault, error and response time root causes.

Resource types: `AWS::XRay::Group`, `AWS::XRay::SamplingRule` and `AWS::XRay::ResourcePolicy`
are all created.

No operation is not implemented, so no page is ruled out by coverage. "Implemented" still says
nothing about behavior: insights, sampling statistics and the service map's statistics need
X-Ray's own processing over time, and are the first things the probe must check.

### Console before iteration 2

This is iteration 2: X-Ray already has a custom console (`features/xray/`, `api/xray/`; the
smoke test sends a test trace with a subsegment, opens it, and finds both on the timeline).

- **Traces** (`/xray`): a card with the segment destination and its status (read only); a
  filter expression field, applied on submit; a time range (5 minutes to 24 hours, relative to
  now); a table of traces (ID, started, duration, response time, the HTTP request, and an
  outcome badge: OK, fault, error, throttle), newest first, polled every 5 seconds through
  every page of `GetTraceSummaries`. "Send a test trace" builds one segment (service, duration,
  HTTP method, URL and status, an error switch, and one optional subsegment) and sends it with
  `PutTraceSegments`, reporting a rejected segment as an error.
- **A trace** (`/xray/$trace`): a timeline of every segment and subsegment (`BatchGetTraces`),
  colored by fault, error and throttle; the selected one's JSON; and a table of the trace's
  services (`GetTraceGraph`): requests, errors, faults, and calls to other services with their
  average time.

What's missing or awkward, against the use cases below:

- **No groups or sampling rules.** Both are what a stack creates (`CfnGroup`,
  `CfnSamplingRule`) and both are created by the release, yet a person can see them only in
  the generic console. A group can't be applied as a filter either.
- **No service map across traces.** `GetServiceGraph` isn't called; the only map is one
  trace's, as a table.
- **A segment is raw JSON only.** Annotations, metadata, HTTP, the AWS block (operation, table,
  request ID), SQL and exceptions with their stack are all there but must be read in JSON.
- **The list hides what summaries carry.** No annotations, users, services, entry point,
  partial flag or root causes; nothing in a row can be clicked to narrow the filter.
- **Filtering is typing only.** No trace ID lookup, no help or examples beyond the placeholder,
  no group picker, no `TimeRangeType`, no absolute range. A syntax error shows as a failed list.
- **The test trace is one service.** It can't make a trace that crosses two services (an edge
  on the map), carry annotations, or send documents a person pastes; so the map and the
  filter expressions that matter (`service()`, `edge()`, `annotation[]`) can't be tried from
  the console.
- **The destination is read only.** `UpdateTraceSegmentDestination` (Transaction Search's
  switch to the `aws/spans` log group) and the encryption config aren't reachable, and nothing
  links to the CloudWatch Logs console when segments go there.
- **No way to start clean.** X-Ray has no operation that deletes traces; they age out. The list
  can only be narrowed by time, five minutes at the shortest.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, the developer guide, and what the CDK
creates.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| GetTraceSummaries | 70 | 247 |
| BatchGetTraces | 65 | 629 |
| GetServiceGraph | 45 | 180 |
| PutTraceSegments | 44 | 209 |
| GetSamplingRules | 41 | 190 |
| GetTraceGraph | 34 | |
| GetInsightSummaries | 32 | |
| GetTimeSeriesServiceStatistics | 30 | |
| CreateSamplingRule | 29 | |
| UpdateSamplingRule | 28 | |
| GetSamplingTargets | 27 | |
| PutTelemetryRecords | 27 | |
| PutEncryptionConfig | 27 | |
| UpdateTraceSegmentDestination | 16 | |
| StartTraceRetrieval | 11 | |
| GetGroups (with `client-xray`) | 10 | |
| CreateGroup (with `client-xray`) | 8 | |

Counts are GitHub's estimates. They are tiny and nearly flat: every X-Ray command sits near 30
in TypeScript, which suggests copies of the SDK's own generated code more than calls. Bare
`CreateGroupCommand` (1,048) and `GetGroupsCommand` (391) are mostly other services' (IAM,
Cognito, Resource Groups), so they were searched again with `client-xray`. Files importing
`@aws-sdk/client-xray`: 166. The Python counts likely include mock and stub code. Few people
call X-Ray's API directly: their SDK or collector sends segments, and they read traces in a
console.

- **How segments arrive.** The X-Ray SDKs send segments over UDP to the X-Ray daemon, which
  calls `PutTraceSegments` (and `PutTelemetryRecords`), and fetch sampling rules with
  `GetSamplingRules` and `GetSamplingTargets`. The SDKs and the daemon have been in maintenance
  mode since 2026-02-25 and reach end of support on 2027-02-25; AWS recommends OpenTelemetry
  (ADOT, or OpenTelemetry with CloudWatch) instead.
  [end of support](https://aws.amazon.com/blogs/mt/announcing-aws-x-ray-sdks-daemon-end-of-support-and-opentelemetry-migration).
  `GetTraceSegmentDestination`'s own doc names an OTLP endpoint beside `PutTraceSegments`.
- **AWS's SDK code examples** cover X-Ray in Java v2 and Kotlin only: `CreateGroup`,
  `GetGroups`, `DeleteGroup`, `GetServiceGraph`, `GetSamplingRules`, `CreateSamplingRule`,
  `DeleteSamplingRule` (file names from code search; this session couldn't read the repo's
  contents directly).
- **The CDK:** `aws_xray` has L1 constructs only: `CfnGroup`, `CfnSamplingRule`,
  `CfnResourcePolicy`, and `CfnTransactionSearchConfig`, which makes X-Ray create a CloudWatch
  Logs log group.
  [aws_xray](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_xray-readme.html).
  More often a stack turns tracing on in other services: `lambda.Function`'s
  `tracing: Tracing.ACTIVE` (or `PASS_THROUGH`),
  [Tracing](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_lambda.Tracing.html);
  API Gateway REST stages, Step Functions and AppSync have similar switches (unverified as
  props). Whether the release's Lambda or API Gateway write segments into X-Ray is for the
  probe.
- **Transaction Search** turns on with `UpdateTraceSegmentDestination` to `CloudWatchLogs`
  and `UpdateIndexingRule`, checked with `GetTraceSegmentDestination` (`ACTIVE`); spans then go
  to the `aws/spans` log group.
  [Enable transaction search](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Enable-TransactionSearch.html)

Tiers:

- **Core:** `PutTraceSegments` (everything starts here, and it's how a console seeds),
  `GetTraceSummaries`, `BatchGetTraces`, `GetTraceGraph`, `GetServiceGraph`. The top of the
  counts, and the whole of the developer guide's console chapters.
- **Common:** groups (`CfnGroup`, SDK examples; also the filter for the map and the list);
  sampling rules (`CfnSamplingRule`, SDK examples, and fetched by every SDK);
  `GetSamplingStatisticSummaries` (cheap to show beside the rules);
  `Get/UpdateTraceSegmentDestination` (Transaction Search); tags on groups and rules;
  `GetTimeSeriesServiceStatistics` (charts for a service on the map).
- **Rare or production-only:** insights (need X-Ray's anomaly detection over time; little
  meaning on a local instance), encryption config, resource policies (other services' and
  accounts' access), indexing rules beyond the default, trace retrieval (Transaction Search
  over a log group), `PutTelemetryRecords` and `GetSamplingTargets` (the daemon's and SDKs'
  own calls).

### Use cases

For a person running the emulator locally, most frequent first:

1. See the trace their code just produced: run an instrumented function or service against the
   instance, find the newest trace, and check its segments, subsegments, annotations, metadata
   and timing. Mostly "did my instrumentation work".
2. Find why a request failed or was slow: filter to faults, errors, a URL, a service or an
   annotation, open the trace, and read the exception and the subsegment that threw.
3. Check segment documents a tool or their own code writes: send them, see which X-Ray rejects
   and why (`UnprocessedTraceSegments`), and how in-progress and partial segments merge.
4. Inspect what a stack created: its groups and sampling rules, their filter expressions and
   fields, and whether a group's expression matches the traces they expect.
5. See how services call each other across recent traces: the service map, with each
   service's requests, errors and faults; open a service's or an edge's traces.
6. Seed test data: send synthetic traces (several services, errors, annotations) to try filter
   expressions, or to test code that reads X-Ray (alarms, dashboards, tools that call
   `GetTraceSummaries`).
7. Tune sampling: create or edit rules, then see which rule matched and how much it sampled.
8. Reset state: delete the groups and sampling rules they made. Traces can't be deleted, so
   "start clean" for traces means hiding everything before a moment.
9. Try Transaction Search: switch the destination to CloudWatch Logs and see spans in the
   `aws/spans` log group.

### How AWS presents it

Researched 2026-12-18 from the X-Ray developer guide and the CloudWatch user guide; items
marked (unverified) come from general knowledge of the console, not from a page read. X-Ray's
pages now live in CloudWatch too, under **X-Ray traces** (Trace Map, Traces), with groups and
sampling rules under CloudWatch's **Settings**; the X-Ray console still has its own.

- **Traces:** a group picker and a filter expression ("Run query"); **Query refiners**, "Refine
  query by" Node, Resource ARN, User, Error root cause message, URL or HTTP status code (presets
  200, 401, 403, 404, 500), each with "Add to query"; a trace ID (X-Ray or W3C form) typed into
  the query opens it. The X-Ray console groups traces by a chosen feature (URL, error root
  cause, resource ARN, instance ID) above the list of IDs with method and response.
  [Viewing traces](https://docs.aws.amazon.com/xray/latest/devguide/xray-console-traces.html)
- **A trace:** its trace map at the top; a summary (request, response code, duration, age); a
  **Segments Timeline** (name, segment status, response code, duration, hosted in, duration
  bars; "Group by nodes"); a **Raw data** tab with the trace's JSON (X-Ray console). Choosing a
  segment opens a panel with tabs **Overview**, **Resources**, **Annotations**, **Metadata**,
  **Exceptions**, **SQL**; a subsegment's Overview adds its ID and parent ID, and Resources
  shows the AWS call (function ARN, table, operation, request ID). Same page as above.
- **Filter expressions:** boolean keywords (`ok`, `error`, `throttle`, `fault`, `partial`,
  `inferred`, `root`), numbers (`responsetime`, `duration`, `http.status`), strings (`http.url`,
  `user`, `name`, `resource.arn`, … with `CONTAINS`, `BEGINSWITH`, `ENDSWITH`), and complex
  keywords: `service(name) {…}`, `edge(a, b) {…}`, `annotation[key]`, `group.name`,
  `rootcause.…`, `id(name:, type:)`. The console reports how many traces matched and how many
  were scanned.
  [Filter expressions](https://docs.aws.amazon.com/en_us/xray/latest/devguide/xray-console-filters.html)
- **Trace map:** service, client and downstream nodes with edges; health by color (green OK, red
  fault, yellow error, purple throttle); choosing a node shows metrics (latency, requests,
  faults), a response time distribution to select a range from, and **View traces** with the
  filter applied; node size by health or traffic.
  [Trace map](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/ServiceLens.html)
- **Groups:** a list; **Create group**: name (32 characters, letters, digits and dashes, can't
  be renamed), filter expression, insights on or off, tags; edit, clone (`<name>-clone`),
  delete (not the Default group). A group is a filter on the Trace Map, Traces and Analytics
  pages. Changing a group's expression affects only later traces.
  [Groups](https://docs.aws.amazon.com/hi_in/xray/latest/devguide/xray-console-groups.md)
- **Sampling rules:** rule name, priority (1 to 9999), reservoir, rate (a percentage in the
  console, 0 to 1 in JSON), service name, service type, host, HTTP method, URL path, resource
  ARN (wildcards `*` and `?`), attributes, and an optional rate boost; rules are evaluated by
  ascending priority, first match wins; the Default rule's reservoir and rate can be changed.
  The **Sampling** page shows per rule a trend in 10-second windows, total matched, total
  sampled, sampled by rate, by reservoir, and borrowed. The guide gives the Default rule two
  ways: reservoir 0 and rate 5% on the console page; priority 10000, reservoir 0, rate 1% in the
  API example.
  [Console](https://docs.aws.amazon.com/xray/latest/devguide/xray-console-sampling.html),
  [API](https://docs.aws.amazon.com/xray/latest/devguide/xray-api-sampling.html)
- **Analytics** (response time distributions and comparisons) and **Insights** (unverified as
  pages here; not read).

### How others present it

- **Google Cloud Trace Explorer:** filters by service, span name, status, duration and kind,
  plus any attribute; a trace ID lookup; a **heatmap** of latency (cells darker with more spans)
  whose selected cell filters the tables; a **Spans** table and a **Grouped** table (by span
  name and service, with average latency); a trace's flyout shows a waterfall or a graph, with
  tabs for attributes, logs and events, and stack traces, and a "Find in trace" search. Worth
  taking: the latency chart that filters the list; grouped rows; search within a trace.
  [Trace Explorer](https://docs.cloud.google.com/trace/docs/finding-traces)
- **Azure Application Insights:** search with property filters (`=`, `!=`, contains), each
  value shown with how many items match; **End-to-end transaction details**: the other matching
  results on the left, a Gantt chart of every event with duration and response code, and a
  details pane (the command or call stack), with related telemetry from the five minutes
  around it. Worth taking: values with counts that add a filter; the next result one click
  away from a trace.
  [Transaction search](https://learn.microsoft.com/en-us/azure/azure-monitor/app/transaction-search-and-diagnostics?view=azureml-api-2)
- **Jaeger** (local, all-in-one): search results show a scatter plot of trace durations above
  the list; a trace is a Gantt chart with a side panel for a span, or a graph, a flame graph,
  a statistics table or JSON; a System Architecture graph of services; a Deep Dependency Graph
  through one service. Comparing two traces colors what's only in one or has more spans.
  [Features](https://www.jaegertracing.io/docs/features/),
  [comparisons](https://medium.com/jaegertracing/trace-comparisons-arrive-in-jaeger-1-7-a97ad5e2d05d)
- **Datadog trace view:** a flame graph (default), a span list grouped by service and sorted by
  time, a waterfall with HTTP status codes, and a map whose error nodes and edges are red; a
  span's **Span Info** shows tags, the error and stack, and the SQL query. Worth taking: errors
  and SQL in the span's first tab rather than a tab each.
  [Trace view](https://docs.datadoghq.com/tracing/trace_explorer/trace_view/?tab=spanlist)
- **LocalStack:** emulates 18 of X-Ray's 38 operations (segments, summaries, traces, both
  graphs, groups, sampling rules, tags), with no X-Ray page; its docs read traces with the CLI,
  and note that segments sharing a trace ID aren't combined. Its separate App Inspector lists
  every call to the emulator with a flow diagram and payloads.
  [X-Ray](https://docs.localstack.cloud/aws/services/xray/),
  [App Inspector](https://docs.localstack.cloud/aws/quickstart-library/application-inspection-tracing/)

Not confirmed from docs: Jaeger's search form fields and how traces are picked to compare;
AWS's Analytics and Insights pages; whether X-Ray's console counts matched and scanned traces
in the CloudWatch version too.

Ideas ranked for a person running the emulator locally:

1. A segment panel by kind, not raw JSON: overview (times, status, HTTP), annotations,
   metadata, the AWS call (operation, function, table, request ID, with a link to that
   service's console where AWS Emulator UI has one), SQL, and exceptions with their stack, with the
   JSON one tab away (AWS's tabs, Datadog's Span Info).
2. Click to filter: an annotation, URL, status, user or service in a row or a segment adds to
   the filter expression (AWS's "Add to query", Azure's values with counts); a trace ID typed
   in opens it; examples of filter expressions to pick from.
3. A service map across recent traces (`GetServiceGraph`) as a graph colored by fault, error
   and throttle, where a service or an edge opens its traces (`service()`, `edge()`) (AWS,
   Jaeger, Datadog). The same picture for one trace.
4. Groups and sampling rules as pages: list, create, edit, delete; a group's expression tried
   against recent traces before saving, and a group picker on the traces list; rules in
   priority order with what each matched and sampled (AWS's Groups and Sampling pages). The
   Default rule editable, the Default group kept.
5. A richer test trace: two or three services calling each other (an edge on the map), with
   annotations and an exception; or paste segment documents, with each rejection's reason.
   Lets a person try the map and the filters without instrumented code.
6. A duration chart above the list, where a point opens its trace and a range narrows the
   filter (Jaeger's scatter plot, GCP's heatmap, AWS's response time distribution).
7. "Since now": hide every trace before a moment, since traces can't be deleted; pause
   polling while reading.
8. The destination editable (X-Ray, CloudWatch Logs), with a link to the `aws/spans` log
   group in the CloudWatch Logs console.
9. Compare two traces (Jaeger); rare locally.

### Probe

**Run 2026-12-19 on 1.0.1296** (the script below):

- Summaries carry `Users`, `Annotations`, `ServiceIds` and `IsPartial` (true for an in-progress
  segment, false once completed). Every filter expression tried was evaluated: `fault`,
  `throttle`, `ok`, `http.status`, `responsetime`, `service()`, `edge()`, `annotation[]`,
  `user`, `http.url CONTAINS`, `service() { fault }` and `rootcause.fault.service`; an invalid
  one fails with `InvalidRequestException`. Ranges over 24 hours are refused. Summaries page.
- GetTraceGraph has edges (checkout to payments) and an `AWS::DynamoDB::Table` node; time-series
  statistics are filled (counts, faults, throttles, a histogram). GetServiceGraph lists services
  (by group too), so layout B's Trace map page is possible: left for the next iteration.
- Groups and sampling rules round-trip; the Default group and the Default rule can't be deleted;
  sampling targets and statistic summaries move.
- Switching the destination to CloudWatch Logs fails with `AccessDeniedException` until the logs
  resource policy lets X-Ray write `aws/spans`: the page shows that error as the call returns it.
- Encryption with a KMS key stays `UPDATING` (it never settled); the console doesn't poll it.
- OTLP on `/v1/traces` answers 501 `NotImplemented`: the open question is closed, no OTLP sender.

What the probe was written to look for, from the model and AWS's docs:

- **Defaults:** `GetTraceSegmentDestination` is `XRay`, `ACTIVE`; `GetEncryptionConfig` is
  `NONE`, `ACTIVE`; `GetSamplingRules` returns a `Default` rule (priority 10000; reservoir and
  rate per the docs above, which disagree); `GetGroups` and whether it lists a `Default` group;
  `GetIndexingRules` returns `Default`.
- **Ingest:** `PutTraceSegments` accepts several documents at once, merges a trace's segments
  from two services, and reports a malformed document in `UnprocessedTraceSegments` with a
  reason; an `in_progress` segment later completed by a full one.
- **Summaries:** `GetTraceSummaries` fills `Annotations`, `Users`, `ServiceIds`, `EntryPoint`,
  `Http`, `HasFault`/`HasError`/`HasThrottle`, `IsPartial` and the root causes; which filter
  expressions it evaluates (`fault`, `http.status`, `responsetime >`, `service("…")`,
  `edge(…)`, `annotation[…]`, `user`, `group.name`), and what an invalid one returns
  (`InvalidRequestException` on AWS, unverified); `TimeRangeType=Event`; a time range over 24
  hours (refused on AWS, unverified); paging with `NextToken`.
- **Traces and graphs:** `BatchGetTraces` with one unknown ID (`UnprocessedTraceIds`);
  `GetTraceGraph` and `GetServiceGraph` list both services, the edge between them, and
  statistics (counts, response times, histograms); an inferred node for a subsegment with
  `namespace: aws` or `remote`; `GetServiceGraph` with `GroupName`;
  `GetTimeSeriesServiceStatistics` with a period.
- **Groups:** create (with insights and tags), get, list, update (filter expression), tag and
  untag, filter traces by `group.name`, delete; deleting `Default` refused (as AWS's guide
  says).
- **Sampling rules:** create, list (in what order), update, `GetSamplingTargets` with a
  statistics document, then whether `GetSamplingStatisticSummaries` reflects it; delete;
  deleting `Default` refused (unverified on AWS; the guide says only that it can be changed).
- **Destination and encryption:** `UpdateTraceSegmentDestination` to `CloudWatchLogs` (status
  `PENDING` then `ACTIVE`?), whether a segment then reaches the `aws/spans` log group and still
  lists in `GetTraceSummaries`; back to `XRay`. `PutEncryptionConfig` with a KMS key.
- **Insights:** `GetInsightSummaries` for a group with insights on answers, even if empty.
- **Other senders (open question):** whether the release accepts OTLP spans on `/v1/traces`,
  and whether its Lambda (active tracing) or API Gateway write segments into X-Ray. If they
  do, use case 1 works with a deployed stack and no SDK; check by hand if the script can't.

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes X-Ray on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-xray.sh
set -uo pipefail

tmp="$(mktemp -d)"
xr() { aws xray "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
hex() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }
now="$(date +%s)"
trace_id() { printf '1-%08x-%s' "$now" "$(hex 12)"; }
since="$((now - 300))"
until="$((now + 60))"

step "Defaults: destination, encryption, sampling rules, groups, indexing rules"
xr get-trace-segment-destination
check "AWS: Destination XRay, Status ACTIVE"
xr get-encryption-config
xr get-sampling-rules --query 'SamplingRuleRecords[].SamplingRule'
check "Default rule: priority 10000; compare reservoir and rate with AWS's docs"
xr get-groups
check "is there a Default group?"
xr get-indexing-rules

step "PutTraceSegments: a trace across two services, with annotations and an edge"
t1="$(trace_id)"; s1="$(hex 8)"; sub1="$(hex 8)"; s2="$(hex 8)"
start="$((now - 2))"
cat >"$tmp/front.json" <<EOF
{"name":"checkout","id":"$s1","trace_id":"$t1","start_time":$start,"end_time":$start.8,
 "user":"alice","annotations":{"customer":"a1","cart_items":3},
 "metadata":{"debug":{"note":"probe"}},
 "http":{"request":{"method":"POST","url":"https://shop.example/cart"},
         "response":{"status":200}},
 "subsegments":[{"name":"payments","id":"$sub1","start_time":$start.1,
   "end_time":$start.6,"namespace":"remote",
   "http":{"request":{"method":"POST","url":"https://payments.example/charge"},
           "response":{"status":200}}},
  {"name":"DynamoDB","id":"$(hex 8)","start_time":$start.6,"end_time":$start.7,
   "namespace":"aws","aws":{"operation":"PutItem","table_name":"orders"}}]}
EOF
cat >"$tmp/back.json" <<EOF
{"name":"payments","id":"$s2","trace_id":"$t1","parent_id":"$sub1",
 "start_time":$start.15,"end_time":$start.55,
 "http":{"request":{"method":"POST","url":"https://payments.example/charge"},
         "response":{"status":200}}}
EOF
xr put-trace-segments --trace-segment-documents "$(jq -c . "$tmp/front.json")" \
  "$(jq -c . "$tmp/back.json")"

step "PutTraceSegments: a fault with an exception, a 429, an in-progress segment, a bad one"
t2="$(trace_id)"; t3="$(trace_id)"; t4="$(trace_id)"; s4="$(hex 8)"
fault="{\"name\":\"checkout\",\"id\":\"$(hex 8)\",\"trace_id\":\"$t2\",\"start_time\":$start,
 \"end_time\":$start.3,\"fault\":true,\"http\":{\"response\":{\"status\":500}},
 \"cause\":{\"exceptions\":[{\"id\":\"$(hex 8)\",\"message\":\"boom\",\"type\":\"Error\"}]}}"
throttle="{\"name\":\"checkout\",\"id\":\"$(hex 8)\",\"trace_id\":\"$t3\",\"start_time\":$start,
 \"end_time\":$start.1,\"error\":true,\"throttle\":true,
 \"http\":{\"response\":{\"status\":429}}}"
open="{\"name\":\"worker\",\"id\":\"$s4\",\"trace_id\":\"$t4\",\"start_time\":$start,
 \"in_progress\":true}"
xr put-trace-segments --trace-segment-documents "$(echo "$fault" | jq -c .)" \
  "$(echo "$throttle" | jq -c .)" "$(echo "$open" | jq -c .)" '{"name":"no-ids"}' 'not json'
check "AWS: the last two in UnprocessedTraceSegments, each with an ErrorCode and Message"

step "GetTraceSummaries: everything in the last five minutes"
sleep 2
xr get-trace-summaries --start-time "$since" --end-time "$until" \
  --query 'TraceSummaries[].{Id:Id,Dur:Duration,Fault:HasFault,Err:HasError,
    Throttle:HasThrottle,Partial:IsPartial,Http:Http,Users:Users,Ann:Annotations,
    Services:ServiceIds[].Name,Entry:EntryPoint.Name,FaultCauses:FaultRootCauses}'
check "4 traces; IsPartial on the in-progress one; annotations, user and both services on t1"

step "Complete the in-progress segment, then summarize it again"
done_doc="{\"name\":\"worker\",\"id\":\"$s4\",\"trace_id\":\"$t4\",\"start_time\":$start,
 \"end_time\":$start.4}"
xr put-trace-segments --trace-segment-documents "$(echo "$done_doc" | jq -c .)"
aws xray get-trace-summaries --start-time "$since" --end-time "$until" --output json |
  jq -c --arg t "$t4" '.TraceSummaries[] | select(.Id == $t) | [.Id, .Duration, .IsPartial]'
check "the completed trace has a duration and is no longer partial"

step "Filter expressions"
for f in 'fault' 'error' 'throttle' 'ok' 'partial' 'http.status = 500' 'responsetime > 0.5' \
  'service("payments")' 'edge("checkout", "payments")' 'annotation[customer] = "a1"' \
  'annotation[cart_items] > 2' 'user = "alice"' 'http.url CONTAINS "/cart"' \
  'service("checkout") { fault }' 'rootcause.fault.service { name = "checkout" }'; do
  printf '%-45s ' "$f"
  aws xray get-trace-summaries --start-time "$since" --end-time "$until" \
    --filter-expression "$f" --output json 2>&1 | jq -c '[.TraceSummaries[]?.Id] | length' ||
    echo "(error above)"
done
step "An invalid filter expression (InvalidRequestException on AWS, unverified)"
xr get-trace-summaries --start-time "$since" --end-time "$until" --filter-expression 'fault AND ('

step "TimeRangeType Event and Service; Sampling; a range over 24 hours (refused on AWS?)"
xr get-trace-summaries --start-time "$since" --end-time "$until" --time-range-type Event \
  --query 'length(TraceSummaries)'
xr get-trace-summaries --start-time "$since" --end-time "$until" --time-range-type Service \
  --query 'length(TraceSummaries)'
xr get-trace-summaries --start-time "$since" --end-time "$until" --sampling \
  --query 'length(TraceSummaries)'
xr get-trace-summaries --start-time "$((now - 3 * 86400))" --end-time "$until" \
  --query 'length(TraceSummaries)'

step "Many traces: does GetTraceSummaries page with NextToken?"
docs=()
for _ in $(seq 1 60); do
  docs+=("{\"name\":\"bulk\",\"id\":\"$(hex 8)\",\"trace_id\":\"$(trace_id)\",\
\"start_time\":$start,\"end_time\":$start.05}")
done
xr put-trace-segments --trace-segment-documents "${docs[@]}" --query 'UnprocessedTraceSegments'
aws xray get-trace-summaries --start-time "$since" --end-time "$until" --no-paginate \
  --output json | jq '{count: (.TraceSummaries | length), next: (.NextToken != null)}'

step "BatchGetTraces: t1 merged from two services, and an unknown ID"
xr batch-get-traces --trace-ids "$t1" "1-00000000-000000000000000000000000" \
  --query '{Traces:Traces[].{Id:Id,Duration:Duration,Segments:length(Segments)},
    Unprocessed:UnprocessedTraceIds}'
check "t1 has 2 segments (plus inferred ones?); the unknown ID in UnprocessedTraceIds"
aws xray batch-get-traces --trace-ids "$t1" --output json |
  jq -r '.Traces[0].Segments[].Document' | jq -c '{name, parent_id, inferred, annotations}'

step "GetTraceGraph: services, edges, statistics"
xr get-trace-graph --trace-ids "$t1" \
  --query 'Services[].{Ref:ReferenceId,Name:Name,Type:Type,Root:Root,
    Stats:SummaryStatistics,Edges:Edges[].{To:ReferenceId,Stats:SummaryStatistics}}'
check "checkout -> payments, an AWS::DynamoDB::Table node for the aws subsegment"

step "GetServiceGraph over the window; GetTimeSeriesServiceStatistics"
xr get-service-graph --start-time "$since" --end-time "$until" \
  --query 'Services[].{Name:Name,Type:Type,Root:Root,Total:SummaryStatistics.TotalCount,
    Faults:SummaryStatistics.FaultStatistics.TotalCount,Edges:length(Edges),
    Histogram:length(ResponseTimeHistogram)}'
xr get-time-series-service-statistics --start-time "$since" --end-time "$until" --period 60 \
  --entity-selector-expression 'service("checkout")' --query 'TimeSeriesServiceStatistics'
check "statistics filled in, or empty?"

step "Groups: create, get, list, update, tags, filter by group, service graph by group"
xr create-group --group-name probe-faults --filter-expression 'fault' \
  --insights-configuration InsightsEnabled=true,NotificationsEnabled=false \
  --tags Key=team,Value=probe
arn="$(aws xray get-group --group-name probe-faults --output json | jq -r .Group.GroupARN)"
xr get-group --group-name probe-faults
xr get-groups --query 'Groups[].[GroupName,FilterExpression]'
xr update-group --group-name probe-faults --filter-expression 'fault OR throttle'
xr list-tags-for-resource --resource-arn "$arn"
xr tag-resource --resource-arn "$arn" --tags Key=stage,Value=dev
xr untag-resource --resource-arn "$arn" --tag-keys team
xr list-tags-for-resource --resource-arn "$arn"
xr get-trace-summaries --start-time "$since" --end-time "$until" \
  --filter-expression 'group.name = "probe-faults"' --query 'TraceSummaries[].Id'
check "AWS applies a group's new expression only to later traces"
xr get-service-graph --start-time "$since" --end-time "$until" --group-name probe-faults \
  --query 'Services[].Name'
xr get-insight-summaries --group-name probe-faults --start-time "$since" --end-time "$until"
xr delete-group --group-name probe-faults
xr delete-group --group-name Default
check "AWS: the Default group can't be deleted"

step "Sampling rules: create, list, update, targets, statistics, delete"
xr create-sampling-rule --sampling-rule '{"RuleName":"probe-cart","Priority":100,
  "FixedRate":0.5,"ReservoirSize":2,"ServiceName":"checkout","ServiceType":"*","Host":"*",
  "HTTPMethod":"POST","URLPath":"/cart*","ResourceARN":"*","Version":1}' \
  --tags Key=team,Value=probe
xr get-sampling-rules \
  --query 'SamplingRuleRecords[].SamplingRule.[RuleName,Priority,FixedRate,ReservoirSize]'
check "listed in priority order?"
xr update-sampling-rule --sampling-rule-update RuleName=probe-cart,FixedRate=0.1
xr get-sampling-targets --sampling-statistics-documents \
  "RuleName=probe-cart,ClientID=$(hex 12),Timestamp=$now,RequestCount=10,SampledCount=3,\
BorrowCount=1"
check "AWS: SamplingTargetDocuments with a FixedRate, ReservoirQuota and Interval"
xr get-sampling-statistic-summaries
check "does the summary count the 10 requests reported above?"
xr delete-sampling-rule --rule-name probe-cart
xr delete-sampling-rule --rule-name Default
check "refused? (unverified on AWS; the guide says the Default rule can be changed)"
xr update-sampling-rule --sampling-rule-update RuleName=Default,FixedRate=0.2
xr get-sampling-rules --query 'SamplingRuleRecords[].SamplingRule.[RuleName,FixedRate]'

step "Destination: CloudWatch Logs (Transaction Search), a segment, then back to X-Ray"
xr update-trace-segment-destination --destination CloudWatchLogs
xr get-trace-segment-destination
check "status PENDING, then ACTIVE?"
t5="$(trace_id)"
xr put-trace-segments --trace-segment-documents \
  "{\"name\":\"spans\",\"id\":\"$(hex 8)\",\"trace_id\":\"$t5\",\"start_time\":$start,\
\"end_time\":$start.2}"
sleep 3
aws logs describe-log-groups --log-group-name-prefix aws/spans --output json 2>&1 |
  jq -c '[.logGroups[]?.logGroupName]'
aws logs filter-log-events --log-group-name aws/spans --output json 2>&1 |
  jq -c '[.events[]?.message] | length'
xr get-trace-summaries --start-time "$since" --end-time "$until" \
  --filter-expression 'service("spans")' --query 'TraceSummaries[].Id'
check "AWS: the span in aws/spans; whether the trace still lists here"
xr update-indexing-rule --name Default --rule '{"Probabilistic":{"DesiredSamplingPercentage":5}}'
xr get-indexing-rules
xr update-trace-segment-destination --destination XRay
xr get-trace-segment-destination

step "Encryption config with a KMS key"
key="$(aws kms create-key --output json 2>/dev/null | jq -r .KeyMetadata.KeyId)"
xr put-encryption-config --type KMS --key-id "$key"
xr get-encryption-config
check "Status UPDATING, then ACTIVE? (unverified)"
xr put-encryption-config --type NONE

step "PutTelemetryRecords (the daemon's own)"
xr put-telemetry-records --telemetry-records \
  "Timestamp=$now,SegmentsReceivedCount=1,SegmentsSentCount=1"

step "OTLP: does the instance accept spans on /v1/traces? (open question)"
key_id="$(aws configure get aws_access_key_id)"
secret="$(aws configure get aws_secret_access_key)"
otel_trace="$(hex 16)"
curl -s --cacert "$EMULATOR_CA" --aws-sigv4 "aws:amz:us-east-1:xray" \
  --user "$key_id:$secret" -H 'content-type: application/json' \
  -X POST "$EMULATOR_ENDPOINT/v1/traces" -d "{\"resourceSpans\":[{\"resource\":
  {\"attributes\":[{\"key\":\"service.name\",\"value\":{\"stringValue\":\"otel-probe\"}}]},
  \"scopeSpans\":[{\"spans\":[{\"traceId\":\"$otel_trace\",\"spanId\":\"$(hex 8)\",
  \"name\":\"GET /\",\"kind\":2,\"startTimeUnixNano\":\"${start}000000000\",
  \"endTimeUnixNano\":\"${start}500000000\"}]}]}]}" -w '\nHTTP %{http_code}\n' | tail -c 300
xr get-trace-summaries --start-time "$since" --end-time "$until" \
  --filter-expression 'service("otel-probe")' --query 'TraceSummaries[].Id'
rm -rf "$tmp"
```

## Plan

### Operations

Everything goes through `sdkCall` from the renderer, typed with the `XRay` namespace that
`src/engine/src/sdk.ts` already exports. Nothing needs the engine: no operation the console calls
streams, takes a file or signs anything, so there is no **engine** mark below and no new
protocol method. Pages are named as in layout A; layouts B and C put the same calls on other
pages (see Layouts).

**Core**

| Operation | Page | For |
| --- | --- | --- |
| PutTraceSegments | Traces | already there; gains presets and pasted documents (below) |
| GetTraceSummaries | Traces, Groups | already there (the list, polled); gains more (below) |
| BatchGetTraces | A trace | already there (the timeline); gains a segment panel by kind |
| GetTraceGraph | A trace | already there (the trace's services as a table) |
| GetServiceGraph | Traces | new: "Services in this range" (below) |

- PutTraceSegments: "Send a test trace" gains presets that cross two services, annotations, a
  user and an exception, and a tab to paste segment documents, listing each rejected one's
  error code and message.
- GetTraceSummaries: the list gains columns from what summaries carry, click to filter and a
  group picker; on Groups, "Try it" counts the traces a filter expression matches.
- GetServiceGraph: a table of every service and its calls across the list's time range and
  group; a row adds `service("…")` to the filter.

**Common**

| Operation | Page | For |
| --- | --- | --- |
| GetGroups | Groups; Traces | new: the list of groups; the group picker |
| CreateGroup | Groups | new: create (name, expression, insights, tags); clone |
| UpdateGroup | Groups | new: edit the filter expression and insights |
| DeleteGroup | Groups | new: delete, not the Default group |
| GetSamplingRules | Sampling rules | new: every rule, in priority order |
| CreateSamplingRule | Sampling rules | new: create |
| UpdateSamplingRule | Sampling rules | new: edit; the Default rule's reservoir and rate only |
| DeleteSamplingRule | Sampling rules | new: delete, not the Default rule |
| GetSamplingStatisticSummaries | Sampling rules | new: matched, sampled, borrowed; polled |
| GetTraceSegmentDestination | Traces | already there (the destination card) |
| UpdateTraceSegmentDestination | Traces | new: switch to X-Ray or CloudWatch Logs |
| ListTagsForResource | Groups, Sampling rules | new: tags in the edit dialogs |
| TagResource, UntagResource | Groups, Sampling rules | new: save changed tags |
| GetTimeSeriesServiceStatistics | Trace map (B only) | one service's statistics over time |

GetGroup isn't called: GetGroups returns every field the Groups page shows.

**Left out**, reachable from the generic console and the catalog (ontology rule 12):

- Insights (`GetInsight`, `GetInsightSummaries`, `GetInsightEvents`, `GetInsightImpactGraph`):
  they need X-Ray's anomaly detection over time, which means little on a local instance. A
  group's insights switch is still set. Whether `GetInsightSummaries` even answers waits on the
  probe's Insights check.
- `GetEncryptionConfig`, `PutEncryptionConfig`: rare locally, and its status may change on its
  own (probe: "Encryption config with a KMS key").
- Resource policies (`PutResourcePolicy`, `ListResourcePolicies`, `DeleteResourcePolicy`): they
  grant other services and accounts access, which a local instance doesn't check.
- `GetIndexingRules`, `UpdateIndexingRule`: rare beyond the Default rule; they matter only
  with Transaction Search.
- Trace retrieval (`StartTraceRetrieval`, `ListRetrievedTraces`, `GetRetrievedTracesGraph`,
  `CancelTraceRetrieval`): Transaction Search over a log group; rare locally, and whether
  segments reach `aws/spans` at all waits on the probe's destination check.
- `PutTelemetryRecords`, `GetSamplingTargets`: the daemon's and the SDKs' own calls, not a
  person's.
- `GetTraceSummaries`' `TimeRangeType` and `Sampling` members: rare; the list keeps the
  default (by trace ID, every trace). The probe's "TimeRangeType Event and Service" check says
  whether they would work.
- Comparing two traces (Jaeger): rare locally.

### Workflows

- See the trace their code just produced: the list polls every 5 seconds (already there);
  open the newest trace; choose a segment; read its overview, annotations and metadata in the
  segment panel (GetTraceSummaries, BatchGetTraces), on Traces and a trace. **Polls.**
- Find why a request failed or was slow: pick an example such as `fault` or
  `responsetime > 1`, or click a row's URL, status, user or service to add it to the filter;
  open a trace; read the subsegment that threw on the panel's Exceptions tab, with its stack
  (GetTraceSummaries, BatchGetTraces), on Traces and a trace.
- Open a trace by ID: type an X-Ray (`1-…-…`) or W3C (32 hex digits) trace ID into the filter
  field; it opens that trace instead of filtering (BatchGetTraces), on Traces.
- Check segment documents: "Send a test trace", tab "Paste documents", one JSON document per
  line or a JSON array; each document X-Ray rejects is listed with its error code and message;
  the rest link to their traces (PutTraceSegments), on Traces. Whether in-progress segments
  merge waits on the probe's "Complete the in-progress segment" check.
- Inspect what a stack created: open Groups and Sampling rules, read each filter expression and
  field; on a group, "View traces" opens Traces filtered by it (GetGroups, GetSamplingRules,
  GetTraceSummaries), on Groups and Sampling rules. Whether `group.name = "…"` filters at all
  waits on the probe's Groups check; if not, the picker applies the group's own expression.
- Try a group's filter expression before saving: "Try it" in the create or edit dialog counts
  the traces it matches in the last 15 minutes and shows X-Ray's error for an invalid one
  (GetTraceSummaries), on Groups.
- See how services call each other: "Services in this range" on Traces lists each service with
  its requests, errors, faults and the services it calls; a row adds `service("…")`, a call
  adds `edge("…", "…")` (GetServiceGraph), on Traces. Whether the statistics are filled in waits
  on the probe's "GetServiceGraph over the window" check.
- Seed test data: "Send a test trace" with a preset (one service, two services calling each
  other, a fault with an exception, a throttle, an in-progress segment), annotations and a user
  (PutTraceSegments), on Traces.
- Tune sampling: create or edit a rule (priority, reservoir, rate as a percentage, matchers,
  attributes, tags); read what each rule matched and sampled, polled every 10 seconds
  (CreateSamplingRule, UpdateSamplingRule, GetSamplingStatisticSummaries), on Sampling rules.
  **Polls.** Whether the statistics ever move without an SDK reporting to the instance waits on
  the probe's "Sampling rules" check; if they don't, the columns show only what X-Ray returns.
- Reset: delete groups and sampling rules they made (DeleteGroup, DeleteSamplingRule), on
  Groups and Sampling rules. **Destructive**: each confirms first, naming the group or rule;
  neither Default can be deleted (the button isn't offered; probe checks the emulator refuses
  too). Traces can't be deleted, so "Hide earlier traces" sets the list's start to now (held in
  the URL, `?since=`), and "Pause" stops polling while reading; neither deletes anything.
- Try Transaction Search: switch the destination to CloudWatch Logs, which confirms first,
  since every later segment goes there; the card polls while its status is `PENDING`, then links
  to the `aws/spans` log group in the CloudWatch Logs console (UpdateTraceSegmentDestination,
  GetTraceSegmentDestination), on Traces. **Polls.** Whether the status passes through
  `PENDING` and whether spans reach the log group wait on the probe's destination check.

### Layouts

Every layout moves Traces from `/xray` to `/xray/traces`, and a trace from `/xray/$trace` to
`/xray/traces/$trace`. The left panel marks a page current for every route under its path
(`isUnder`), so with Traces at `/xray` it would stay current on every other X-Ray page. `/xray`
redirects to `/xray/traces`, so nothing that links there breaks. The smoke test opens X-Ray by
its left-panel label and finds pages by heading, so its steps keep working; its list of X-Ray's
pages gains the new labels.

**A. Today's pages, extended, with Groups and Sampling rules (recommended).** Pages: Traces
(`/xray/traces`), a trace (`/xray/traces/$trace`), Groups (`/xray/groups`), Sampling rules
(`/xray/sampling-rules`). Left panel: Traces, Groups, Sampling rules.

Traces keeps its card, filter and table, and gains: a group picker; an Examples menu of filter
expressions; a trace ID typed into the field opens it; X-Ray's error under the field for an
invalid expression, with the last list kept; Pause and "Hide earlier traces"; columns for
services, user and a partial badge, and badges a click adds to the filter; "Services in this
range" (a collapsible table from GetServiceGraph); the destination editable. "Send a test trace"
gains presets, annotations, a user and a "Paste documents" tab.

```
X-Ray > Traces
Traces                                           [Pause] [Hide earlier traces] [Send a test trace]
Segments go to X-Ray · ACTIVE                                                [Change destination]
Group [All traces v]  Filter [fault AND service("payments")        ] [Examples v] [Run]
Last [15 minutes v]                                    3 traces since 10:02 (earlier ones hidden)
+----------------------------------------------------------------------------------------------+
| Trace ID              Started   Duration  Request               Status  Services     Outcome |
| 1-6762a1f0-8c3e…      10:04:12  0.80 s    POST /cart            500     checkout     Fault   |
|                                           [http.url]            [500]   [payments]  [user]   |
| 1-6762a1d2-11ab…      10:03:40  0.10 s    GET /health           429     checkout     Throttle|
+----------------------------------------------------------------------------------------------+
> Services in this range (2)
  checkout   3 requests · 2 faults · calls payments (1, 0.40 s)
```

A trace keeps its timeline and its services table; choosing a span opens a panel beside the
timeline with tabs Overview (name, IDs, times, status, HTTP, user), Annotations (each with "Add
to filter"), Metadata, AWS call (operation, table, queue or function, request ID; a link to
AWS Emulator UI's console for that service where one exists), SQL, Exceptions (message, type, stack),
and JSON. Tabs with nothing to show are hidden. The tab is named "AWS call", not AWS's
"Resources", since the ontology bars unqualified "resource".

```
X-Ray > Traces > 1-6762a1f0-8c3e…
1-6762a1f0-8c3e5d41a9b0c2e7f1d3a6b8                     0.80 s · POST /cart · 500 · Fault
+----------------------------------------------+ +---------------------------------------+
| checkout     |##########################| 0.80 | | checkout · segment                    |
|   payments   |  ################|         0.50 | | Overview|Annotations|Exceptions|JSON  |
|   DynamoDB   |                   ###|     0.10 | |                                       |
| payments     |   ############|            0.40 | | boom (Error)                          |
|                                              | |   at charge (pay.js:42)               |
|                                              | |   at handler (index.js:7)             |
+----------------------------------------------+ +---------------------------------------+
Services in this trace
  checkout   1 request · 1 fault · calls payments (1, 0.40 s), DynamoDB (1, 0.10 s)
```

Groups is a table (name, filter expression, insights, notifications, ARN with a copy button)
with Create group, and per row Edit, Clone, View traces and Delete. Sampling rules is a table
in priority order (name, priority, reservoir, rate, service, host, method, URL path, and
matched, sampled and borrowed), with Create rule, and per row Edit and Delete.

```
X-Ray > Groups
Groups                                                                          [Create group]
+----------------------------------------------------------------------------------------------+
| Name           Filter expression          Insights  Notifications                            |
| Default        (every trace)              off       off            [View traces] [Edit]      |
| probe-faults   fault OR throttle          on        off            [View traces] [Edit] [...]|
+----------------------------------------------------------------------------------------------+
```

Serves: see the newest trace, find a failure, check documents, seed, inspect what a stack made,
reset, and Transaction Search, each from a page the person already knows. Awkward: the map
across traces is a table, not a picture; moving from one trace to the next means going back to
the list. Resembles today's X-Ray console, IAM's top-level pages with dialogs, S3's object
panel (a plain aside, no drawer) and its tags editor. About 12 new files (segment panel and its
tabs, filter helpers with their tests, groups page and dialogs, sampling rules page and
dialogs) and 6 changed. Needs nothing that doesn't exist yet.

**B. Trace map first, as CloudWatch's X-Ray pages.** Pages: Trace map (`/xray/map`), Traces
(`/xray/traces`), a trace (`/xray/traces/$trace`), Groups, Sampling rules (as in A). Left panel:
Trace map, Traces, Groups, Sampling rules.

The Trace map is a picture of every service across a time range and group (GetServiceGraph):
nodes in columns by their depth from the clients that call in, edges as arrows, each node's
ring colored by its share of faults, errors and throttles. Choosing a node or an edge opens a
panel: requests, faults, errors, throttles, average latency, the response time histogram as
bars, a chart over time (GetTimeSeriesServiceStatistics, drawn as CloudWatch's metric chart
is), and View traces, which opens Traces filtered by `service("…")` or `edge("…", "…")`. A
trace's page draws its own map the same way above its timeline (GetTraceGraph). Everything
else is as in A, without the "Services in this range" table.

```
X-Ray > Trace map
Trace map                                      Group [All traces v]  Last [15 minutes v]
+-------------------------------------------------------------+ +--------------------------+
|                                                             | | payments                 |
|   ( client ) ----> ( checkout ) ----> ( payments )          | | 3 requests · 1 fault     |
|                         |              (red 33%)            | | avg 0.40 s               |
|                         +---------> [ DynamoDB orders ]     | | |#  ##  #|  latency      |
|                                                             | | [View traces]            |
+-------------------------------------------------------------+ +--------------------------+
```

Serves the service map well, and matches what AWS's documentation shows. Awkward: it rests on
the probe's least certain checks (whether GetServiceGraph and GetTimeSeriesServiceStatistics
return edges and statistics at all, and an inferred node for an `aws` subsegment); with empty
statistics the first page shows bare boxes. Drawing a graph is new work: a hand-written layered
layout in SVG, like `features/cloudwatch/metric-chart.tsx`, fine for the few services a local
stack has; a layout library (elkjs, dagre) would be a new npm package, so this plan doesn't
propose one. Resembles CloudWatch's metric chart and IAM's top-level pages. About 18 new files.

**C. One explorer page, as Jaeger and Azure.** Pages: Traces (`/xray/traces`, with the chosen
trace in `?trace=`), a trace's full page (`/xray/traces/$trace`, linked "Open full page"),
Settings (`/xray/settings`, tabs Groups, Sampling rules and Segment destination). Left panel:
Traces, Settings.

Traces draws every listed trace as a point (start time against duration, colored by outcome)
above the list; choosing a point or a row opens the trace on the right, its timeline above the
segment panel; dragging across the chart narrows the filter with `duration >= … AND
duration <= …`. Settings follows CloudWatch's own Settings, which holds groups and sampling
rules.

```
X-Ray > Traces
Traces                                                      [Pause] [Send a test trace]
Group [All v]  Filter [fault                          ] [Examples v]  Last [15 min v]
 dur |      .        x                                          (x fault, . ok)
 1 s |  .     .   .      x     .
     +------------------------------------------------------ time
+-------------------------------+ +--------------------------------------------------+
| 1-6762a1f0…  10:04  0.80 s  x | | 1-6762a1f0…  POST /cart · 500   [Open full page] |
| 1-6762a1d2…  10:03  0.10 s    | | checkout   |###############|                   |
| 1-6762a1c9…  10:03  0.20 s    | |   payments    |########|                       |
|                               | | Overview|Annotations|Exceptions|JSON             |
+-------------------------------+ +--------------------------------------------------+
```

Serves finding a failure and moving from trace to trace (the next one is a click away), and the
duration chart spots outliers. Awkward: the timeline gets half the width; groups and sampling
rules, which a stack creates, sit one tab deeper behind "Settings"; the destination moves off
Traces. Resembles S3's objects with their panel and CloudWatch's metric chart. About 15 new
files, with the most changes to today's Traces page.

Recommended: **A**. It keeps today's pages and the smoke test's steps, answers eight of the nine
use cases fully and the ninth (the service map) as a table, uses patterns AWS Emulator UI already has,
and needs no new component, package or protocol method. B's picture of the map rests on probe
checks that haven't run; it can be added as a page later, once the probe shows GetServiceGraph
returns edges and statistics.

### Needs permission

- No new `@aws-sdk/client-*` package: `@aws-sdk/client-xray` (3.1184.0) is already an engine
  dev dependency, and `src/engine/src/sdk.ts` already exports its `XRay` namespace.
- No new npm, Python or Nix dependency in any layout. Layout B draws its graph by hand in SVG;
  a graph layout library would need asking first, and this plan proposes none.
- No shadcn component to add: tabs, dialog, alert-dialog, dropdown-menu, select, switch,
  table, badge and textarea already exist in `components/ui/`.
- No new protocol method: every call goes through `sdkCall`.
- No new ontology term or rule. Segment, subsegment, annotation, metadata, filter expression,
  group, sampling rule, reservoir, trace map and segment destination are X-Ray's own words. The
  segment panel's "AWS call" tab avoids AWS's "Resources", which the ontology bars unqualified.
- Not a permission, but worth knowing: layout A reuses S3's tags editor
  (`features/s3/pairs-editor.tsx`), which would move to `components/` so both consoles share it.

### Decision

2026-12-18: Andrew approved the research. 2026-12-18 18:23 UTC: he chose the recommended layouts
for this console and four others ("Build with those"), and left the smaller questions to the
safer choice. Settled so:

- **Layout A**: today's pages, extended, with Groups and Sampling rules.
- **Traces stay at `/xray`** and a trace at `/xray/$trace`: no route moves. Groups
  (`/xray/groups`) and Sampling rules (`/xray/sampling-rules`) are new sibling pages. One cost:
  the left panel counts a page current for every route under its path, so Traces also shows as
  current on Groups and Sampling rules (see Build, left for the next iteration).
- **S3's tags editor is not moved**: X-Ray imports `features/s3/pairs-editor.tsx` where it is,
  for tags, a rule's attributes and a test trace's annotations. Follow-up: move it to
  `components/` so both consoles share it from there.
- **No service map picture in this build** (layout B's Trace map): it waits on the probe showing
  that GetServiceGraph returns edges and statistics. "Services in this range" is a table.
- **The build doesn't wait for the probe.** Where behavior rests on an unrun check, the console
  takes the choice that works either way: the group picker applies the group's own filter
  expression rather than `group.name = "…"`; the sampling columns show whatever X-Ray returns.

No new package, component, protocol method or term.

## Build

2026-12-18, iteration 2 (layout A).

Added:

- `src/frontend/src/features/xray/filters.ts`: filter clauses from clicks (`service()`,
  `edge()`, `annotation[]`, user, URL, status), joining two expressions with AND, a trace ID
  (X-Ray or W3C) told from an expression, the examples, and the Traces page's search
  (`?filter=`, `?group=`, `?since=`)
- `src/frontend/src/features/xray/segment-details.ts`: a segment document read into the panel's
  tabs (overview, annotations, metadata, AWS call, SQL, exceptions with their stack), and the
  SQS queue an AWS call names
- `src/frontend/src/features/xray/segment-panel.tsx`: the panel beside the timeline; empty tabs
  hidden; Exceptions first when there are some; an annotation opens Traces filtered by it; an
  SQS call links to the queue in AWS Emulator UI's SQS console
- `src/frontend/src/features/xray/groups.ts`, `groups-page.tsx`, `group-dialogs.tsx`: groups
  (name, filter expression, insights, notifications, ARN), with create, edit, clone
  (`<name>-clone`, with its tags), view traces, and delete (ConfirmDelete); the Default group
  can't be deleted or cloned, and its filter expression can't change; "Try it" counts the
  traces an expression matches in the last 15 minutes, with X-Ray's own error for a bad one;
  tags read and saved as changes (TagResource, UntagResource)
- `src/frontend/src/features/xray/sampling.ts`, `sampling-rules-page.tsx`,
  `sampling-rule-dialog.tsx`: rules in priority order, with what each matched, sampled and
  borrowed (polled every 10 seconds); create, edit (Default: reservoir and rate only), delete
  (not Default); the rate as a percentage; attributes and tags
- Tests: `src/frontend/test/xray-filters.test.ts`, `xray-segments.test.ts`,
  `xray-sampling.test.ts`

Changed:

- `src/frontend/src/api/xray/client.ts`, `map.ts`, `queries.ts`: summaries carry users,
  services, annotations and the partial flag; a list's start can be held (`since`); the service
  graph across a range (GetServiceGraph, by group); pasted documents' rejections returned, not
  thrown; the destination switched (UpdateTraceSegmentDestination, polled while PENDING);
  groups, sampling rules, sampling statistics and tags
- `src/frontend/src/features/xray/traces-page.tsx`: group picker, Examples, a trace ID opens
  the trace, X-Ray's error under the field with the last list kept, Pause and "Hide earlier
  traces" (held in `?since=`), columns for status, services and user that add to the filter
  when clicked, a Partial badge, "Services in this range" (read once opened; a service or a call
  adds `service()` or `edge()`), and "Change destination" (confirms first) with a link to the
  `aws/spans` log group
- `src/frontend/src/features/xray/send-trace-dialog.tsx`: presets (one service, two services
  with annotations, a fault with an exception, a throttle, one in progress), a downstream
  service, a user, annotations, an exception, in progress; a "Paste documents" tab that lists
  each rejected document's code and message and links the traces X-Ray took
- `src/frontend/src/features/xray/segments.ts`: `testTraceDocuments` (several documents),
  presets, typed annotation values, pasted documents, and the traces X-Ray took
- `src/frontend/src/features/xray/trace-page.tsx`: the segment panel beside the timeline
- `src/frontend/test/xray-map.test.ts`: the new summary members and mappers

Shared files, written as exact edits for the parent session to apply (other consoles were built
in the same checkout): `src/frontend/src/router.tsx` (`validateSearch` on `/xray`, routes for
`/xray/groups` and `/xray/sampling-rules`), `src/frontend/src/features/service-views.ts` (two
paths and pages), `src/desktop/test/smoke.mjs` (X-Ray's pages, and the step below).

Smoke step: send a test trace with a subsegment and find both on the timeline (as before); send
the "A fault with an exception" preset, type its trace ID into the filter field to open it,
select the downstream `payments` segment and find "Card declined" in its panel (`17-xray`);
create group `smoke-faults` with expression `fault` and see it listed (`17-xray-groups`), then
"View traces" shows Traces with the group picked; create sampling rule `smoke-rule` and see it
listed (`17-xray-sampling`). Opening the trace by ID keeps the step off the probe's unrun checks
(ServiceIds, filter evaluation).

Checks: none ran in this session (no node_modules, and the Nix dev shell can't download the
emulator). To run on Andrew's machine: just verify, just smoke-desktop 9483 and its
screenshots, just check, and the probe in the Research section. The new and changed unit tests
(`xray-map`, `xray-filters`, `xray-segments`, `xray-sampling`) did pass under plain
`node --test` here, since they import only the repo's own files; nothing was type-checked or
linted.

Left for the next iteration:

- Done in iteration 3 (Traces moved to `/xray/traces`): the left panel marks Traces current on Groups and Sampling rules, since `/xray` is their
  parent path. Fix in `components/nav-paths.ts` (the longest matching page wins) or move Traces
  to `/xray/traces` as the plan first proposed.
- Done in iteration 3: move `features/s3/pairs-editor.tsx` to `components/` and import it from there in both
  consoles.
- Done in iteration 3 (see Probe): the probe, then: whether `ServiceIds`, `Users`, `Annotations` and `IsPartial` are filled;
  which filter expressions the release evaluates; whether GetServiceGraph has edges and
  statistics (then layout B's Trace map page); whether sampling statistics move; whether the
  destination passes through PENDING and spans reach `aws/spans`.
- The AWS call tab links only an SQS queue; Lambda functions and DynamoDB tables could link once
  the probe shows what the release's own segments record.
- Not built from the plan: a group's "View traces" relies on its expression, not
  `group.name`; a trace's own service map stays a table.

## Iterations

- 2026-12-18: iteration 2 (build, layout A): groups and sampling rules as pages, the segment
  panel by kind, click to filter, trace ID lookup, richer and pasted test traces, the
  destination editable, and the services in a range; built before the probe.
- 2026-12-19: iteration 3: ran the probe; Traces moved to /xray/traces (and a trace to /xray/traces/$trace) so Groups and Sampling rules are current on their own; PairsEditor comes from components/. Claude's call (review delegated).
