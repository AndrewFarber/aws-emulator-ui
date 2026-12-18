# X-Ray console (`xray`)

Status: plan
Release: 1.0.1296 · Category: Developer Tools · Custom console: Traces (`/xray`: the segment
destination, recent traces filtered by a filter expression and a time range, and "Send a test
trace") and a trace (`/xray/$trace`: its timeline, one segment's JSON, and its service map)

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

### Current console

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
   service's console where Slipwork has one), SQL, and exceptions with their stack, with the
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

Not run yet: this session couldn't download the release (2026-12-18). Run it before the plan.

What the probe should look for, from the model and AWS's docs:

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
    Thr:HasThrottle,Partial:IsPartial,Http:Http,Users:Users,Ann:Annotations,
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
