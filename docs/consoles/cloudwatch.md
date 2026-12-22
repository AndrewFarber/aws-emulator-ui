# CloudWatch console (`cloudwatch`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Management & Governance · Custom console: Alarms
(`/cloudwatch/alarms`: name, state, metric, condition, actions on or off; counts and a filter by
state, a name filter, alarms in ALARM first; create a metric alarm on one metric with one SNS
topic, delete) and an alarm's page (`/cloudwatch/alarms/$alarm`: state
and reason, details, actions with an on and off switch, its metric over the last hour with the
threshold, history; set the state to ALARM or OK); Metrics (`/cloudwatch/metrics`: every metric
filtered by namespace and by name or dimension, one charted over 1, 6 or 24 hours with a
statistic and a period, with the alarms that watch it; put one datapoint)

## Research

### Model

59 operations, 56 implemented (API 2010-08-01; the model offers JSON 1.0, Query and Query
compatibility, and AWS Emulator UI calls it with JSON 1.0, the first in `sdk-service.ts`'s order). The
model binds no model resources; an alarm is addressed by its name, a metric by its namespace,
name and dimensions together, a dashboard by its name. Not implemented:
`CreateResourceMetricsConfiguration`, `DeleteResourceMetricsConfiguration` and
`UpdateResourceMetricsConfiguration`; none is one a console needs.

The nouns that matter for a console:

- Alarm: `DescribeAlarms` (paginated; filtered by `AlarmNames`, `AlarmNamePrefix`, `StateValue`,
  `ActionPrefix`, `AlarmTypes`, and a composite alarm's relations through
  `ChildrenOfAlarmName` and `ParentsOfAlarmName`), `DeleteAlarms` (several names at once),
  `DescribeAlarmsForMetric` (the metric alarms on one metric; not math or composite alarms).
  `DescribeAlarms` answers three lists: `MetricAlarms`, `CompositeAlarms` and `LogAlarms`.
- MetricAlarm: `PutMetricAlarm` creates or replaces one. Beyond what the console sets today, it
  takes a description, `OKActions` and `InsufficientDataActions`, `ActionsEnabled`,
  `DatapointsToAlarm` (M out of N), `ExtendedStatistic` (percentiles), `Unit`, `Metrics` (a
  metric math expression, or an anomaly detection band with `ThresholdMetricId`), `Tags`, and
  four newer members: `EvaluationCriteria` (a PromQL query), `EvaluationWindow` (sliding or wall
  clock), `EvaluationInterval` and `WarmUpConfiguration`, plus `ActionConfiguration`.
- CompositeAlarm: `PutCompositeAlarm` (`AlarmRule` such as `ALARM("a") OR ALARM("b")`, actions,
  and an `ActionsSuppressor` alarm with wait and extension periods).
- LogAlarm: `PutLogAlarm`, an alarm on a scheduled Logs Insights query
  (`ScheduledQueryConfiguration`, `QueryResultsToEvaluate`, `QueryResultsToAlarm`, threshold).
  New; the current console neither lists nor reads log alarms.
- AlarmState and AlarmAction: `SetAlarmState` (until the next evaluation),
  `EnableAlarmActions`, `DisableAlarmActions`.
- AlarmHistory: `DescribeAlarmHistory` (paginated; by `HistoryItemType`: `ConfigurationUpdate`,
  `StateUpdate`, `Action`, and two for contributors; a date range; `ScanBy`). Each item carries
  a summary and `HistoryData`, a JSON document with the old and new state and the datapoints
  that decided it (on AWS).
- AlarmMuteRule: `PutAlarmMuteRule` (a schedule, the alarms to mute, start and expiry),
  `GetAlarmMuteRule`, `ListAlarmMuteRules`, `DeleteAlarmMuteRule`. New: AWS's own basics
  scenario uses them.
- AlarmContributor: `DescribeAlarmContributors` (the series that put a multi-series alarm, such
  as a PromQL one, in ALARM).
- Metric: `ListMetrics` (paginated; by namespace, name, dimension filters, `RecentlyActive`).
- MetricData: `PutMetricData` (up to many datums per call; each a value, or `Values` with
  `Counts`, or `StatisticValues`, with a timestamp, unit and `StorageResolution` of 1 or 60
  seconds), `GetMetricData` (queries, each a `MetricStat` or an `Expression`: metric math,
  `SEARCH`, or a Metrics Insights `SELECT`; with `Label`, `ReturnData`, `LabelOptions` for a
  time zone, `MaxDatapoints` and `ScanBy`; each result has a `StatusCode` and `Messages`).
- MetricStatistic: `GetMetricStatistics` (the older read; up to 1,440 datapoints, not in
  order, with extended statistics).
- Dashboard: `PutDashboard` (a JSON body; answers `DashboardValidationMessages`),
  `GetDashboard`, `ListDashboards`, `DeleteDashboards`.
- MetricDataQueryDefinition: `Put`/`Get`/`List`/`DeleteMetricDataQueryDefinition`, saved
  metric queries with a path that makes folders. New, and rare locally.
- Tags: `TagResource`, `UntagResource`, `ListTagsForResource` on an alarm's or another ARN.
- Production-only nouns, for completeness: anomaly detectors, Contributor Insights rules and
  reports, managed insight rules, metric streams (to Firehose), metric widget images, OTel
  enrichment, datasets and their KMS keys, resource metrics configuration.

Resource types: `AWS::CloudWatch::Alarm`, `AWS::CloudWatch::CompositeAlarm`,
`AWS::CloudWatch::Dashboard` and `AWS::CloudWatch::MetricStream` are created;
`AWS::CloudWatch::AnomalyDetector` is not, so an `AnomalyDetectionAlarm` from the CDK deploys
without its model. `AWS::CloudWatch::InsightRule` isn't among the release's recognised types at
all.

Nothing a console wants is not implemented. "Implemented" says nothing about whether the
release evaluates alarms on a schedule, honours `DatapointsToAlarm` and missing data, runs
metric math, `SEARCH` or Metrics Insights, evaluates composite alarms, or publishes metrics for
other services or from embedded metric format logs; that is the probe's job.

### Console before iteration 2

Three pages, from `src/frontend/src/features/cloudwatch/` and `src/frontend/src/api/cloudwatch/`:

- **Alarms** (`/cloudwatch/alarms`): every metric and composite alarm (`DescribeAlarms` with
  `AlarmTypes` of `MetricAlarm` and `CompositeAlarm`, all pages, polled every 5 s), as a table
  of name, a state badge, the metric and statistic ("Metric math" or "Composite alarm" when
  there's no single metric), the condition (`> 10 for 2 of 3 × 60 s`, or a composite alarm's
  rule) and whether actions are enabled; Delete per row, confirmed. **Create alarm** is a dialog:
  name, namespace, metric name, dimensions, statistic, period (10 s to 1 hour), condition,
  threshold, evaluation periods, missing data, and one SNS topic for ALARM (from the SNS
  console's topics), through `PutMetricAlarm`.
- **An alarm** (`/cloudwatch/alarms/$alarm`, found by `DescribeAlarms` with its name): the
  name, state badge and ARN; the state's reason and since when; details (metric, dimensions,
  condition, missing data, description); actions for ALARM, OK and insufficient data, an SNS
  topic shown by its name, with a switch for `EnableAlarmActions` and `DisableAlarmActions`;
  the metric over the last hour with a dashed threshold line (`GetMetricData`, polled every
  15 s), for a metric alarm on one metric; the history as a table of time, type and summary
  (`DescribeAlarmHistory`, all pages, every 5 s). **Set state** picks ALARM or OK with a reason
  (`SetAlarmState`); setting it refreshes the SQS console too, since an SNS action can reach a
  queue.
- **Metrics** (`/cloudwatch/metrics`): every metric (`ListMetrics`, all pages, every 10 s) as a
  table of namespace, name and dimensions, narrowed by a namespace select and a name filter.
  Choosing one charts it above the table (an SVG line with hover, `GetMetricData`): the last
  hour, 6 hours or 24 hours, a statistic (average, sum, minimum, maximum, sample count) and a
  period. **Put metric data** adds one datapoint, timestamped now, with a unit, to a typed or
  the chosen metric (`PutMetricData`).

The smoke test creates an alarm whose action is an SNS topic subscribed by a queue, sets it to
ALARM and finds the notification in the queue; then puts a datapoint and finds the metric
listed. CloudFormation's stack resources have no link to an alarm's page
(`cloudformation/resource-pages.ts` lists no `AWS::CloudWatch::*` type).

What's missing or awkward, measured against the use cases below:

- **Testing an alarm by its data:** only `SetAlarmState`, which lasts until the next
  evaluation. There's no way to put the datapoints that would breach it (several, one per
  period, a few minutes back), so the person can't see whether the alarm itself works, and
  Set state offers no INSUFFICIENT_DATA. Nothing says whether this release evaluates alarms.
- **Seeding metrics:** one value per put, timestamped now. No several values or datapoints at
  once, no chosen timestamp, no statistic set, no high resolution. A period of 10 s is offered
  for every metric, though only high-resolution metrics have one (AWS's publishing guide).
- **Reading metrics:** the list shows no latest value or last datapoint, so finding which
  metric a test just moved means charting each. A name filter only: dimension values (a
  function's name, a queue's name) aren't searchable. The chart shows one metric only, never
  two side by side (Errors against Invocations), with relative ranges only, no auto refresh
  control, no values as a table, and the chosen metric isn't in the URL, so a reload loses it
  and other pages can't link to it.
- **Alarms and metrics apart:** a metric's chart doesn't list the alarms on it
  (`DescribeAlarmsForMetric`), and an alarm's metric doesn't open on the Metrics page. No
  "create an alarm from this chart"; the create dialog retypes the namespace, name and
  dimensions.
- **The alarm list:** no filter by state or name, no counts per state, no time of the last
  change, no selecting several to delete (resetting after a test means deleting one by one),
  and log alarms (`LogAlarms`) are never asked for. A composite alarm's rule is shown as text,
  without links to the alarms it names or to the composite alarms that name this one.
- **What a stack set:** OK and insufficient-data actions show, but only SNS topics are named;
  `DatapointsToAlarm` shows only within the condition; no tags, no extended statistic, no unit,
  no actions suppressor. A metric math alarm has no chart, though its `Metrics` hold the query.
  No editing: changing a threshold means the generic console. Lambda, Auto Scaling and Systems
  Manager actions show as raw ARNs.
- **History:** summaries only. `HistoryData` (the datapoints that decided a state) isn't
  shown, there's no filter by type, and every page is read every 5 s, which grows with the
  history.
- **Dashboards:** nothing. The CDK's `Dashboard` creates them, the release creates the resource
  type, and AWS's basics scenario puts and reads one.
- **Metric math and Metrics Insights:** nothing beyond one `MetricStat` per chart.
- **Small things:** no copy for an alarm's ARN or a metric's identity; the create dialog's
  only action is one SNS topic for ALARM; no description or tags at create.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| PutMetricData | 1,226 | 6,688 |
| GetMetricData | 780 | 3,248 |
| DescribeAlarms | 474 | 3,544 |
| GetMetricStatistics | 465 | 8,016 |
| ListMetrics | 244 | 12,112 (inflated: other libraries have a `list_metrics`) |
| PutMetricAlarm | 235 | 3,020 |
| GetDashboard | 141 | |
| ListDashboards | 124 | |
| DeleteAlarms | 116 | |
| DescribeAlarmHistory | 103 | 832 |
| SetAlarmState | 76 | 1,396 |
| DescribeAlarmsForMetric | 74 | |
| PutDashboard | 62 | |
| EnableAlarmActions | 56 | |
| PutAnomalyDetector | 47 | |
| PutCompositeAlarm | 35 | |

Counts are GitHub's estimates, with forks, vendored code and tests. One more count matters:
`"CloudWatchMetrics" "_aws"` in TypeScript finds 1,266 files, as many as
`PutMetricDataCommand`. That is embedded metric format: JSON log lines that CloudWatch Logs
turns into metrics (AWS Lambda Powertools' metrics write it). So about as much code publishes
metrics through logs as through the API, and whether this release extracts them decides
whether those metrics ever appear locally.

- **AWS's SDK examples** (JavaScript v3, read from the code library page): actions for
  PutMetricAlarm (classic and PromQL), DeleteAlarms, DescribeAlarmContributors,
  DescribeAlarmsForMetric, Disable and EnableAlarmActions, the four mute rule operations,
  ListMetrics, PutMetricData, and Start, Get and StopOTelEnrichment. The basics scenario lists
  metrics and counts them per namespace, creates a PromQL alarm with actions disabled, reads its
  contributors, reads GetMetricStatistics for 24 hours, puts and gets a dashboard, puts a mute
  rule (`cron(0 2 * * SUN)` for two hours), then deletes them.
  [javascript_3_cloudwatch_code_examples](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_cloudwatch_code_examples.html)
- **The CDK** (read from the `aws_cloudwatch` readme's first 100,000 characters): `Metric`, and
  helpers on other constructs (`fn.metricErrors()`), most averaging over 5 minutes and counts
  summing; `Alarm` or `metric.createAlarm()` (`threshold`, `evaluationPeriods`, comparison
  `>=` by default), with actions from `aws-cloudwatch-actions` such as `SnsAction`;
  `CompositeAlarm` with `AlarmRule.anyOf`, `allOf`, `not`, `atLeast` and an
  `actionsSuppressor`; `MathExpression` and `SearchExpression`; `AnomalyDetectionAlarm` (an
  `ANOMALY_DETECTION_BAND()` expression; its detector is not created here); `Dashboard` with
  `GraphWidget` and others; and the newer `PromQLAlarm` and `AlarmMuteRule`.
  [aws_cloudwatch readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_cloudwatch-readme.html)
- **Other services' metrics:** AWS's list names `AWS/Lambda`, `AWS/SQS`, `AWS/SNS`,
  `AWS/ApiGateway`, `AWS/DynamoDB`, `AWS/S3`, `AWS/Events`, `AWS/States` and `AWS/Kinesis`;
  the alarms a CDK stack makes usually watch these. Whether the release publishes any is for the
  probe; the Metrics page's empty text already claims that SQS and SNS add their own.
  [aws-services-cloudwatch-metrics](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/aws-services-cloudwatch-metrics.html)
- **Publishing:** a new metric can take up to 15 minutes to appear in ListMetrics on AWS, and
  2 minutes to return data; publish 0 rather than nothing when alarms should see quiet periods;
  high-resolution metrics read with periods of 1, 5, 10 or 30 seconds or multiples of 60.
  [publishingMetrics](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/publishingMetrics.html)

Tiers:

- **Core:** PutMetricData, ListMetrics, GetMetricData, DescribeAlarms, PutMetricAlarm,
  DeleteAlarms, SetAlarmState, DescribeAlarmHistory. The top of every count, what the CDK
  creates, and what testing an alarm takes. All are in the console today.
- **Common:** GetMetricStatistics (the older read; GetMetricData covers it in a console);
  DescribeAlarmsForMetric; Enable and DisableAlarmActions; PutCompositeAlarm (the CDK's
  `CompositeAlarm`); dashboards (Put, Get, List, Delete: the CDK's `Dashboard`, the basics
  scenario); metric math and `SEARCH` in GetMetricData; tags on alarms.
- **Rare or production-only:** anomaly detectors (47, and their resource type isn't created),
  log alarms and PromQL alarms (new; depend on scheduled queries and OTLP ingestion), mute rules
  (in the basics scenario, but a schedule matters little on a short local run), alarm
  contributors, metric data query definitions, Contributor Insights, metric streams, widget
  images, OTel enrichment, datasets, resource metrics configuration: cost, fleet and
  cross-account features with little meaning on a local instance. They stay reachable from the
  generic console.

### Use cases

For a person running the emulator locally, most frequent first:

1. Check that an alarm a stack created notifies the right place: open it, read its metric,
   condition and actions, force ALARM (and OK), and see the notification reach the SNS topic's
   queue, email or Lambda.
2. See the metrics their code or the services published: find a namespace (their own, or
   `AWS/Lambda`, `AWS/SQS`), see which metrics moved during the last run and their latest
   values, chart one or two over the last minutes.
3. Drive an alarm with data instead of a forced state: put datapoints that breach (or don't)
   over enough periods, then watch the alarm change state, its history explain why, and its
   actions run. This tests the threshold, `DatapointsToAlarm` and missing data, not only the
   wiring.
4. Seed metrics for a test or a demo: several values, at chosen times in the last hours, as a
   statistic set, or through an embedded metric format log line, the way Powertools writes.
5. Follow a flow live: keep an alarm or a chart open while triggering requests, with the
   history and the chart refreshing.
6. Check what else a stack configured: composite alarms and the alarms they combine,
   dashboards and their widgets, tags, actions suppressors, alarms with actions disabled.
7. Reset state: delete several alarms (a stack's leftovers, the test's), delete dashboards.
   Metrics can't be deleted in CloudWatch; they age out, so a reset means a new namespace or a
   new instance.
8. Try a metric math expression or a `SEARCH` against local metrics before putting it in a
   stack (an error rate from Errors and Invocations).
9. Hand an alarm or a metric to other code: copy an alarm's name or ARN, or a metric's
   namespace, name and dimensions as JSON or as CLI flags.

### How AWS presents it

Researched 2026-12-18 from the CloudWatch user guide; items marked (unverified) come from
general knowledge of the console, not from a page read.

- **Navigation:** the left panel has Alarms (All alarms), Metrics (All metrics), Dashboards,
  Settings and "Favorites and recents", where a person stars an alarm.
  [AlarmThatSendsEmail](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/AlarmThatSendsEmail.html)
- **Alarm types:** metric alarms (one metric or a math expression), PromQL alarms, log alarms
  (a scheduled Logs Insights query, M out of N over recent runs) and composite alarms (a rule
  over others). Actions: SNS for every type; EC2 and EC2 Auto Scaling for metric alarms;
  investigations and Systems Manager OpsItems or incidents. Actions run only on a change of
  state, and CloudWatch doesn't check that they exist. `SetAlarmState` lasts until the next
  comparison. History is kept 30 days. Dashboards show ALARM red and INSUFFICIENT_DATA grey.
  Same page.
- **Alarms list:** columns Name, State, Last state update, Conditions and Actions, a state
  filter, a search box, and an Actions menu with Edit, Delete and Disable or Enable actions
  (unverified). **An alarm's page:** tabs Details (the description, rendered as Markdown, for
  runbook links), Actions, History, and Parent alarms for alarms in a composite rule
  (unverified beyond Details, which the log alarm page names).
  [Alarm-On-Logs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Alarm-On-Logs.html)
- **Create alarm** (a wizard): **Select metric** (browse by namespace or search, tick a
  metric; on **Graphed metrics** choose the statistic, including custom percentiles such as
  `p95.45`, and the period); **Specify metric and conditions** (the metric's graph; **Whenever
  metric is** greater, lower or equal **than** a threshold; **Additional configuration**:
  **Datapoints to alarm** for M out of N, **Missing data treatment**, and **Percentiles with
  low samples**); **Configure actions** (a **Notification** per state, ALARM, OK or
  INSUFFICIENT_DATA, each to an SNS topic, **Add notification**; Auto Scaling, EC2, Lambda,
  investigation and Systems Manager actions); **Add name and description** (Markdown); **Preview
  and create**.
  [ConsoleAlarms](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/ConsoleAlarms.html)
- **Missing data:** `missing` (the default; all missing gives INSUFFICIENT_DATA), `ignore`
  (keep the state), `breaching`, `notBreaching`. CloudWatch reads more datapoints than the
  evaluation periods (the evaluation range), uses real points first, fills gaps with the
  treatment only when too few are real, and avoids premature alarms; the page has a table of
  five datapoint patterns and each treatment's resulting state.
  [alarms-and-missing-data](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarms-and-missing-data.html)
- **All metrics, Browse:** choose a namespace (EC2, Lambda), then a dimension grouping
  (**Per-Instance Metrics**, **By Function Name**); a sortable table of metrics with an
  information pop-up per name; a tick box graphs a metric, the heading's box graphs all;
  choosing a name or a dimension value and **Add to search** narrows the list; the search box
  matches metric and dimension names, and only metrics with data in the last two weeks;
  **Actions** > **Add to dashboard**; a **Source** tab edits the graph as JSON.
  [viewing_metrics_with_cloudwatch](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/viewing_metrics_with_cloudwatch.html)
- **Graphing:** **Graphed metrics** lists each metric with its **Label** (editable, or a
  dynamic label), **Statistic** and **Period**, and a **Duplicate** action; **Options** chooses
  line, stacked area, number, gauge, bar or pie, and **Add horizontal annotation** (label,
  value, fill above, below or between); predefined time ranges or custom; **Refresh options**
  with **Auto refresh** or every 1, 2, 5 or 15 minutes; **Actions** > **Share** (a URL) and
  **Add to dashboard**; a **Multi source query** tab for PromQL.
  [graph_a_metric](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/graph_a_metric.html)
- **Metric math:** on **Graphed metrics**, **Math expression** > **Start with empty
  expression** adds a row whose **Details** hold the expression, referencing other rows by
  **Id** (`m1+m2`, `e1-MIN(e1)`; ids start lowercase and can be renamed `errors`); functions
  include `SUM`, `METRICS()`, `RATE`, `FILL`, `IF`, `SEARCH` (not for alarms) and
  `ANOMALY_DETECTION_BAND`; the page's example divides Lambda Errors by Invocations.
  [using-metric-math](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/using-metric-math.html#metric-math-syntax)
- **Metrics Insights:** a SQL query over up to two weeks of data, in an editor with sample
  queries or a builder that browses metrics and dimensions; `GROUP BY` and `ORDER BY` for top N;
  runs through GetMetricData.
  [query_with_cloudwatch-metrics-insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/query_with_cloudwatch-metrics-insights.html)
- **Dashboards:** a JSON body of up to 500 widgets on a 24-column grid (`metric`, `text`, `log`,
  `alarm`, `explorer`, `chart`), with `start`, `end`, `periodOverride` and variables; a metric
  widget lists `[Namespace, MetricName, DimName, DimValue, {…}]` arrays (`"."` repeats the one
  above) or expressions, with `view`, `stat`, `period`, `annotations`, `region`.
  [CloudWatch-Dashboard-Body-Structure](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch-Dashboard-Body-Structure.html)
- **Embedded metric format:** a log event that is one JSON object with `_aws.Timestamp` and
  `_aws.CloudWatchMetrics` (namespace, dimension sets, metric names with unit and resolution)
  becomes metrics; timestamps more than 14 days back or 2 hours ahead are dropped.
  [CloudWatch_Embedded_Metric_Format_Specification](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch_Embedded_Metric_Format_Specification.html)

### How others present it

- **Google Cloud Metrics Explorer:** **Select a metric** by resource type and metric type, with a
  case-insensitive search over any part of the name and a switch to include metrics with no
  recent data; **Filter** and **Aggregation** (a function, and group by labels); **Show
  breakdown** splits the chart by a label to find a spike's source; **Add query** charts more
  metrics, and **Create ratio** divides two; **Link** gives a URL holding the chart; **Download
  CSV**; **Save as** > **Alert policy** opens a policy with the metric filled in. Worth taking:
  several metrics on one chart, a link that holds the chart, an alarm made from a chart, CSV.
  [metrics-explorer](https://docs.cloud.google.com/monitoring/charts/metrics-explorer)
- **Google Cloud alerting policies:** create from **Select a metric**, a **Rolling window**,
  **Condition type** Threshold, **Alert trigger** (any, a percent of, or all series), a
  **Retest window** and **Evaluation missing data**, notification channels, **Notify on alert
  closure**, and **Documentation** in Markdown. Worth taking: plain words for when the alarm
  fires; documentation shown with the alarm.
  [using-alerting-ui](https://docs.cloud.google.com/monitoring/alerts/using-alerting-ui)
- **Azure Monitor metrics explorer:** **Select a scope**, then a metric and an aggregation;
  the last 24 hours by default; a **time brush** to zoom, arrows to pan by half the span;
  **Add filter** on a dimension's values; **Apply splitting** into one line per value (top 10 by
  default); **Add metric** and **New chart**; **Share** > **Copy link**, **Download to Excel**;
  **New alert rule** from the chart carries the metric, filters and splitting into the rule.
  Worth taking: split by a dimension, zoom by dragging, a rule from the chart.
  [analyze-metrics](https://learn.microsoft.com/en-us/azure/azure-monitor/metrics/analyze-metrics)
- **LocalStack:** its CloudWatch emulation implements 20 of 55 operations: metric alarms
  evaluate with statistics, comparisons and missing data; composite alarms are accepted but not
  evaluated; only SNS topics act; SQS (`Approximate*`, `NumberOfMessagesSent`) and Lambda
  (`Invocations`, `Errors`) publish metrics; no anomaly detection, extended statistics, metric
  streams or alarm units. Its resource browser creates alarms (every field of the API, tags and
  actions), puts metric data, and edits and deletes both. Worth taking: which service metrics an
  emulator is expected to publish, and the list of things to probe.
  [LocalStack cloudwatch](https://docs.localstack.cloud/aws/services/cloudwatch/)
- **Grafana's CloudWatch data source:** reads with ListMetrics (one call per dimension chosen,
  to fill the next menu) and GetMetricData; with **Match Exact** off it writes `SEARCH`
  expressions for wildcards; importable dashboards for Lambda, EC2, RDS and logs. Worth taking:
  choosing dimensions from menus filled by ListMetrics; the probe should try `SEARCH`, since
  tools such as this rely on it.
  [Grafana aws-cloudwatch](https://grafana.com/docs/grafana/latest/datasources/aws-cloudwatch/)

Not confirmed from docs: AWS's alarm list columns, filters and detail tabs beyond Details;
LocalStack's charts, if any; Grafana's endpoint setting for a local emulator.

Ideas ranked for a person running the emulator locally:

1. **Test an alarm on its page:** besides Set state (with INSUFFICIENT_DATA too), "Put
   breaching data" that puts one datapoint per period over the evaluation periods, a few
   minutes back, above or below the threshold, then follows the state, the history (with
   `HistoryData`'s datapoints expanded) and where each action went (an SNS topic linked to its
   console). Depends on the probe showing that the release evaluates alarms (LocalStack's does).
2. **A metrics list that shows what moved:** each metric's latest value and time and a small
   sparkline (one GetMetricData call for many queries), recently active first, searchable by
   name and dimension value (AWS's Add to search, GCP's search); a namespace then a dimension
   grouping, as AWS browses.
3. **Charts with several metrics:** tick metrics to chart together, each with its statistic,
   period and label (AWS's Graphed metrics, GCP's Add query); a math row (`errors /
   invocations * 100`) for the common ratio; relative and absolute ranges, auto refresh, a
   values table and CSV (GCP); the chart's state in the URL (GCP's Link, AWS's Share).
4. **Alarms and metrics joined:** a chart lists the alarms on its metric
   (`DescribeAlarmsForMetric`) and offers "Create alarm" with the metric filled in (GCP, Azure);
   an alarm's metric opens on the Metrics page; math alarms chart their expression.
5. **A better alarm list:** counts per state and a state filter (`StateValue`), a name filter,
   last change, selecting several to delete or to turn actions off; log alarms listed; a
   composite alarm's rule with its alarms linked both ways (`ChildrenOfAlarmName`,
   `ParentsOfAlarmName`); `AWS::CloudWatch::Alarm` linked from CloudFormation's stack resources.
6. **Alarm create and edit as AWS's wizard has it, in one form:** actions per state (ALARM, OK,
   INSUFFICIENT_DATA) to SNS topics or Lambda functions, datapoints to alarm, description in
   Markdown, tags, and missing data explained with AWS's table; editing an alarm fills the same
   form (`PutMetricAlarm` replaces it).
7. **Seeding datapoints:** several values or a series (one per minute over the last hour), a
   timestamp, a statistic set, high resolution; a sample embedded metric format line to write
   through the Logs console, if the probe shows extraction.
8. **Dashboards:** list, delete, and show one: its widgets laid out on the grid, metric widgets
   drawn with the same chart, alarm widgets as state badges, text as Markdown, and its body as
   JSON to copy.
9. **Small things:** copy an alarm's ARN, and a metric as JSON or as `--namespace … --metric-name
   … --dimensions …`; composite alarm create (`ALARM("a") OR ALARM("b")`) from chosen alarms.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- PutMetricData takes values, Values/Counts, statistic sets and high resolution; timestamps
  too far back or ahead are refused (`InvalidParameterValue`). ListMetrics lists at once, with
  filters.
- GetMetricStatistics and GetMetricData work: percentiles, math with ReturnData, SEARCH (one
  series per host). **The release publishes service metrics** (SQS's and SNS's after use) and
  **extracts embedded metric format** from CloudWatch Logs.
- A new alarm is INSUFFICIENT_DATA with actions enabled. **The release evaluates alarms**: it
  left INSUFFICIENT_DATA within 30 s, though to OK on data meant to breach, so a test of an
  alarm by its data isn't reliable yet; SetAlarmState is, and its actions notify.
- DescribeAlarmHistory has configuration, state and action entries; composite alarms are
  accepted, a malformed rule refused (`ValidationError`); dashboards put, list, get and delete.

What the probe should look for, from the model and AWS's docs:

- `PutMetricData`: several datums in one call; `Values` with `Counts`; `StatisticValues`;
  `StorageResolution` 1 and a 10-second period on it; a 10-second period on a standard
  metric; timestamps two hours back (accepted), more than two weeks back and more than two hours
  ahead (refused, as EMF's rules say; unverified for the API); a unit, and reading by unit.
- `ListMetrics`: whether a new metric appears at once (AWS: up to 15 minutes); filters by
  namespace, name, a dimension name with and without a value, `RecentlyActive=PT3H`; paging
  with `NextToken` past 500.
- `GetMetricStatistics` and `GetMetricData`: each statistic, `p90`, `SampleCount` from a
  statistic set; `MetricStat` and an `Expression` (`m1 * 2`, `SUM(METRICS())`, `FILL`, `RATE`),
  `ReturnData` false; `SEARCH('{Probe,Host} Load', 'Average', 60)`; a Metrics Insights
  `SELECT AVG(Load) FROM SCHEMA("Probe", Host) GROUP BY Host`; `Label`; `ScanBy`; `StatusCode`
  and `Messages` on what it can't do.
- Alarm evaluation, the question the console most depends on: a new alarm starts in
  INSUFFICIENT_DATA; with breaching datapoints it reaches ALARM on its own, and how soon; with
  `DatapointsToAlarm` 2 of 3; with missing data `breaching` and `notBreaching` and no data;
  `SetAlarmState` reverted at the next evaluation; history entries `StateUpdate` and `Action`
  with `HistoryData`.
- Actions: SNS to an SQS queue on ALARM and on OK (the smoke test shows ALARM through
  `SetAlarmState` reaches the queue); none while actions are disabled; a Lambda ARN as an
  action, and an action that doesn't exist.
- `DescribeAlarms` filters: `StateValue`, `AlarmNamePrefix`, `ActionPrefix`, `AlarmTypes`,
  `ChildrenOfAlarmName`, `ParentsOfAlarmName`, `MaxRecords` paging; `DescribeAlarmsForMetric`.
- Composite alarms: created with a rule over two alarms, evaluated when a child goes to ALARM
  (LocalStack doesn't), an invalid rule refused, `ActionsSuppressor`; deleting a child that a
  composite names (AWS refuses, unverified).
- Tags on an alarm's ARN; `PutMetricAlarm` again with the same name replacing it, and a
  `ConfigurationUpdate` history entry.
- Dashboards: put a valid and an invalid body (`DashboardValidationMessages`,
  `InvalidParameterInput`), list with size and last modified, get the body back unchanged,
  delete several.
- Service metrics: after SQS sends and receives and SNS publishes, whether `AWS/SQS` and
  `AWS/SNS` metrics exist (the Metrics page's empty text says they do).
- Embedded metric format: a JSON log line with `_aws` written through `PutLogEvents`, then
  whether its metric appears.
- Log alarms and mute rules: created and listed; a mute rule silencing an action.
- `DeleteAlarms` with several names, and with a name that doesn't exist (AWS's answer
  unverified).

The probe script, to run (then run again on a new release):

```sh
#!/usr/bin/env bash
# Probes CloudWatch (alarms and metrics) on a throwaway emulator: the core and
# common operations in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-cloudwatch.sh
# It sleeps a few minutes in all, waiting for alarms to evaluate.
set -uo pipefail

ns=Probe
tmp="$(mktemp -d)"
cw() { aws cloudwatch "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
ago() { date -u -d "-$1" +%Y-%m-%dT%H:%M:%SZ; }
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

step "A queue subscribed to a topic, to see alarm actions arrive"
topic="$(aws sns create-topic --name probe-alarms --output json | jq -r .TopicArn)"
qurl="$(aws sqs create-queue --queue-name probe-alarms --output json | jq -r .QueueUrl)"
qarn="$(aws sqs get-queue-attributes --queue-url "$qurl" --attribute-names QueueArn \
  --output json | jq -r .Attributes.QueueArn)"
aws sns subscribe --topic-arn "$topic" --protocol sqs --notification-endpoint "$qarn" \
  --attributes RawMessageDelivery=true >/dev/null
messages() {
  aws sqs receive-message --queue-url "$qurl" --max-number-of-messages 10 --wait-time-seconds 2 \
    --output json | jq -r '.Messages[]?.Body | (fromjson? // {}) | .NewStateValue // "?"'
}

step "PutMetricData: one value, several datums, Values/Counts, a statistic set, high resolution"
cw put-metric-data --namespace "$ns" --metric-name Load --value 3 --unit Count \
  --dimensions Host=web-1
cw put-metric-data --namespace "$ns" --metric-data "[
  {\"MetricName\": \"Load\", \"Dimensions\": [{\"Name\": \"Host\", \"Value\": \"web-2\"}],
   \"Value\": 5, \"Timestamp\": \"$(ago '2 minutes')\"},
  {\"MetricName\": \"Latency\", \"Values\": [10, 20, 30], \"Counts\": [1, 2, 1],
   \"Unit\": \"Milliseconds\"},
  {\"MetricName\": \"Batch\", \"StatisticValues\": {\"SampleCount\": 3, \"Sum\": 11,
   \"Minimum\": 2, \"Maximum\": 5}},
  {\"MetricName\": \"Fast\", \"Value\": 1, \"StorageResolution\": 1}
]"
check "accepted with no output"

step "PutMetricData: timestamps far back and ahead"
cw put-metric-data --namespace "$ns" --metric-name Old --value 1 --timestamp "$(ago '15 days')"
cw put-metric-data --namespace "$ns" --metric-name Future --value 1 --timestamp \
  "$(date -u -d '+3 hours' +%Y-%m-%dT%H:%M:%SZ)"
check "AWS refuses or drops both (unverified for the API); accepted, refused, or listed?"

step "ListMetrics: at once? filters; RecentlyActive"
cw list-metrics --namespace "$ns" --query 'Metrics[].[MetricName,Dimensions]'
check "AWS can take up to 15 minutes; every metric above at once?"
cw list-metrics --namespace "$ns" --metric-name Load --dimensions Name=Host,Value=web-2
cw list-metrics --namespace "$ns" --dimensions Name=Host --query 'length(Metrics)'
check "2: a dimension name alone matches any value"
cw list-metrics --recently-active PT3H --query 'length(Metrics)'
cw list-metrics --query 'Metrics[].Namespace' | jq -c 'unique'
check "which namespaces exist on a fresh instance besides Probe"

step "GetMetricStatistics: statistics, a percentile, the statistic set, by unit"
cw get-metric-statistics --namespace "$ns" --metric-name Load --dimensions Name=Host,Value=web-1 \
  --start-time "$(ago '10 minutes')" --end-time "$(now)" --period 60 \
  --statistics Average Sum SampleCount Maximum
cw get-metric-statistics --namespace "$ns" --metric-name Latency --start-time "$(ago '10 minutes')" \
  --end-time "$(now)" --period 60 --extended-statistics p90
check "p90 from Values/Counts (20 or 30)"
cw get-metric-statistics --namespace "$ns" --metric-name Batch --start-time "$(ago '10 minutes')" \
  --end-time "$(now)" --period 60 --statistics SampleCount Sum Minimum Maximum
check "SampleCount 3, Sum 11, Minimum 2, Maximum 5"
cw get-metric-statistics --namespace "$ns" --metric-name Load --dimensions Name=Host,Value=web-1 \
  --start-time "$(ago '10 minutes')" --end-time "$(now)" --period 60 --statistics Sum \
  --unit Seconds
check "a unit the data wasn't put with: no datapoints"

step "GetMetricData: MetricStat, math, ReturnData, SEARCH, Metrics Insights, periods"
q() { printf '{"Namespace":"%s","MetricName":"%s","Dimensions":[{"Name":"Host","Value":"%s"}]}' \
  "$ns" Load "$1"; }
cw get-metric-data --start-time "$(ago '10 minutes')" --end-time "$(now)" --scan-by \
  TimestampAscending --metric-data-queries "[
  {\"Id\": \"a\", \"MetricStat\": {\"Metric\": $(q web-1), \"Period\": 60, \"Stat\": \"Sum\"},
   \"ReturnData\": false},
  {\"Id\": \"b\", \"MetricStat\": {\"Metric\": $(q web-2), \"Period\": 60, \"Stat\": \"Sum\"},
   \"Label\": \"web-2\"},
  {\"Id\": \"total\", \"Expression\": \"FILL(a, 0) + FILL(b, 0)\", \"Label\": \"Total\"},
  {\"Id\": \"double\", \"Expression\": \"b * 2\"},
  {\"Id\": \"rate\", \"Expression\": \"RATE(b)\"}
]" | jq '.MetricDataResults[] | {Id, Label, StatusCode, Values, Messages}'
check "a hidden (ReturnData false); b, total, double and rate computed, each COMPLETE"
cw get-metric-data --start-time "$(ago '10 minutes')" --end-time "$(now)" --metric-data-queries \
  "[{\"Id\": \"s\", \"Expression\": \"SEARCH('{$ns,Host} MetricName=\\\"Load\\\"', 'Sum', 60)\"}]" |
  jq '.MetricDataResults[] | {Label, StatusCode, Values, Messages}'
check "SEARCH returns one series per host (Grafana relies on it)"
cw get-metric-data --start-time "$(ago '10 minutes')" --end-time "$(now)" --metric-data-queries \
  "[{\"Id\": \"i\", \"Period\": 60, \"Expression\": \"SELECT SUM(Load) FROM SCHEMA($ns, Host) GROUP BY Host\"}]" |
  jq '.MetricDataResults[] | {Label, StatusCode, Values, Messages}'
check "Metrics Insights: run, refused, or an empty result with Messages"
cw get-metric-data --start-time "$(ago '5 minutes')" --end-time "$(now)" --metric-data-queries \
  "[{\"Id\": \"f\", \"MetricStat\": {\"Metric\": {\"Namespace\": \"$ns\", \"MetricName\": \"Fast\"},
    \"Period\": 1, \"Stat\": \"Sum\"}},
    {\"Id\": \"t\", \"MetricStat\": {\"Metric\": $(q web-1), \"Period\": 10, \"Stat\": \"Sum\"}}]" |
  jq '.MetricDataResults[] | {Id, StatusCode, Values, Messages}'
check "a 1 s period on the high-resolution metric works; 10 s on a standard one: AWS refuses"

step "PutMetricAlarm: a threshold alarm with actions for ALARM and OK, and tags"
cw put-metric-alarm --alarm-name probe-high --alarm-description 'Load is **high**' \
  --namespace "$ns" --metric-name Load --dimensions Name=Host,Value=web-1 --statistic Maximum \
  --period 60 --evaluation-periods 2 --datapoints-to-alarm 2 --threshold 10 \
  --comparison-operator GreaterThanThreshold --treat-missing-data missing \
  --alarm-actions "$topic" --ok-actions "$topic" --tags Key=team,Value=probe
cw describe-alarms --alarm-names probe-high --query 'MetricAlarms[0].[StateValue,StateReason,ActionsEnabled,DatapointsToAlarm]'
check "INSUFFICIENT_DATA at first, actions enabled"
arn="$(aws cloudwatch describe-alarms --alarm-names probe-high --output json | jq -r '.MetricAlarms[0].AlarmArn')"
cw list-tags-for-resource --resource-arn "$arn"

step "Breaching data, then wait for the alarm to evaluate by itself"
for m in 3 2 1; do
  cw put-metric-data --namespace "$ns" --metric-name Load --dimensions Host=web-1 --value 50 \
    --timestamp "$(ago "$m minutes")" >/dev/null
done
for i in 1 2 3 4 5 6; do
  sleep 30
  state="$(aws cloudwatch describe-alarms --alarm-names probe-high --output json | jq -r '.MetricAlarms[0].StateValue')"
  echo "after $((i * 30)) s: $state"
  [ "$state" = ALARM ] && break
done
check "the release evaluates alarms: ALARM within about a minute or two, or never"
messages
check "an ALARM notification arrived on the queue, if the state changed"

step "SetAlarmState: OK, then whether the next evaluation sets it back"
cw set-alarm-state --alarm-name probe-high --state-value OK --state-reason 'probe: forced'
cw describe-alarms --alarm-names probe-high --query 'MetricAlarms[0].[StateValue,StateReason]'
messages
check "an OK notification (OK action)"
sleep 70
cw describe-alarms --alarm-names probe-high --query 'MetricAlarms[0].[StateValue,StateReason]'
check "back to ALARM if it evaluates (the data still breaches), still OK if it doesn't"

step "Actions disabled: a state change notifies no one"
cw disable-alarm-actions --alarm-names probe-high
cw set-alarm-state --alarm-name probe-high --state-value ALARM --state-reason 'probe: silent'
messages
check "no message while actions are disabled"
cw enable-alarm-actions --alarm-names probe-high
cw set-alarm-state --alarm-name probe-high --state-value INSUFFICIENT_DATA --state-reason 'probe: x'
cw describe-alarms --alarm-names probe-high --query 'MetricAlarms[0].StateValue'

step "DescribeAlarmHistory: types, order, HistoryData"
cw describe-alarm-history --alarm-name probe-high --scan-by TimestampDescending \
  --query 'AlarmHistoryItems[].[Timestamp,HistoryItemType,HistorySummary]'
cw describe-alarm-history --alarm-name probe-high --history-item-type StateUpdate --max-records 1 |
  jq '.AlarmHistoryItems[0].HistoryData | fromjson? // .'
check "ConfigurationUpdate, StateUpdate and Action entries; HistoryData with oldState,"
check "newState and the datapoints that decided an evaluated change"

step "Missing data: notBreaching and breaching alarms on a metric with no data"
for t in notBreaching breaching; do
  cw put-metric-alarm --alarm-name "probe-missing-$t" --namespace "$ns" --metric-name Silent \
    --statistic Sum --period 60 --evaluation-periods 1 --threshold 1 \
    --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data "$t" >/dev/null
done
sleep 90
cw describe-alarms --alarm-name-prefix probe-missing --query 'MetricAlarms[].[AlarmName,StateValue]'
check "notBreaching: OK; breaching: ALARM (AWS's table), if it evaluates"

step "A metric math alarm"
cw put-metric-alarm --alarm-name probe-math --evaluation-periods 1 --threshold 20 \
  --comparison-operator GreaterThanThreshold --metrics "[
  {\"Id\": \"m1\", \"MetricStat\": {\"Metric\": $(q web-1), \"Period\": 60, \"Stat\": \"Sum\"},
   \"ReturnData\": false},
  {\"Id\": \"e1\", \"Expression\": \"m1 * 2\", \"Label\": \"Double\", \"ReturnData\": true}]"
cw describe-alarms --alarm-names probe-math --query 'MetricAlarms[0].[StateValue,Metrics]'

step "Composite alarm over two alarms; children and parents; a bad rule"
cw put-composite-alarm --alarm-name probe-any --alarm-rule \
  'ALARM("probe-high") OR ALARM("probe-math")' --alarm-actions "$topic"
cw put-composite-alarm --alarm-name probe-bad --alarm-rule 'ALARM("nope") OR'
check "a malformed rule: AWS refuses with InvalidParameterValue (unverified)"
cw set-alarm-state --alarm-name probe-high --state-value ALARM --state-reason 'probe: child'
sleep 10
cw describe-alarms --alarm-names probe-any --alarm-types CompositeAlarm \
  --query 'CompositeAlarms[0].[StateValue,StateReason]'
check "the composite alarm goes to ALARM when a child does (LocalStack's doesn't)"
cw describe-alarms --children-of-alarm-name probe-any --query '[MetricAlarms[].AlarmName,CompositeAlarms[].AlarmName]'
cw describe-alarms --parents-of-alarm-name probe-high --query 'CompositeAlarms[].AlarmName'

step "DescribeAlarms filters and paging; DescribeAlarmsForMetric"
cw describe-alarms --state-value ALARM --query '[MetricAlarms[].AlarmName,CompositeAlarms[].AlarmName]'
cw describe-alarms --action-prefix "$topic" --query 'MetricAlarms[].AlarmName'
cw describe-alarms --alarm-types MetricAlarm CompositeAlarm LogAlarm \
  --query '{metric: length(MetricAlarms), composite: length(CompositeAlarms), log: length(LogAlarms || `[]`)}'
page="$(aws cloudwatch describe-alarms --max-records 2 --no-paginate --output json)"
echo "$page" | jq '{names: [.MetricAlarms[].AlarmName], NextToken}'
[ "$(echo "$page" | jq -r '.NextToken // empty')" != "" ] || check "no NextToken at 2 of 5"
cw describe-alarms-for-metric --namespace "$ns" --metric-name Load \
  --dimensions Name=Host,Value=web-1 --query 'MetricAlarms[].AlarmName'
check "probe-high only: not the math alarm on the same metric (AWS's doc)"

step "PutMetricAlarm again replaces the alarm"
cw put-metric-alarm --alarm-name probe-high --namespace "$ns" --metric-name Load \
  --dimensions Name=Host,Value=web-1 --statistic Maximum --period 60 --evaluation-periods 1 \
  --threshold 100 --comparison-operator GreaterThanThreshold
cw describe-alarms --alarm-names probe-high --query 'MetricAlarms[0].[Threshold,AlarmActions,StateValue]'
check "threshold 100, no actions now (replaced whole), state kept or reset"

step "Dashboards: put a valid and an invalid body, list, get, delete"
body='{"start":"-PT1H","widgets":[{"type":"metric","x":0,"y":0,"width":12,"height":6,
 "properties":{"metrics":[["Probe","Load","Host","web-1"],[".",".",".","web-2"]],
 "region":"us-east-1","stat":"Sum","period":60,"title":"Load"}},
 {"type":"alarm","x":12,"y":0,"width":6,"height":6,"properties":{"alarms":["'"$arn"'"]}},
 {"type":"text","x":0,"y":6,"width":6,"height":3,"properties":{"markdown":"# Probe"}}]}'
cw put-dashboard --dashboard-name probe --dashboard-body "$body"
cw put-dashboard --dashboard-name probe-bad --dashboard-body '{"widgets":[{"type":"nope"}]}'
check "DashboardValidationMessages or InvalidParameterInput for the bad one"
cw list-dashboards
check "name, ARN, LastModified and Size"
aws cloudwatch get-dashboard --dashboard-name probe --output json | jq '.DashboardBody | fromjson | .widgets | length'
check "3: the body comes back as put"
cw delete-dashboards --dashboard-names probe probe-bad

step "Service metrics: SQS and SNS after use"
aws sqs send-message --queue-url "$qurl" --message-body hi >/dev/null
aws sqs receive-message --queue-url "$qurl" >/dev/null
aws sns publish --topic-arn "$topic" --message hi >/dev/null
sleep 5
cw list-metrics --namespace AWS/SQS --query 'Metrics[].MetricName' | jq -c 'unique'
cw list-metrics --namespace AWS/SNS --query 'Metrics[].MetricName' | jq -c 'unique'
check "does the release publish service metrics at all? (the Metrics page's empty text says so)"

step "Embedded metric format through CloudWatch Logs"
aws logs create-log-group --log-group-name /probe/emf >/dev/null 2>&1
aws logs create-log-stream --log-group-name /probe/emf --log-stream-name s >/dev/null 2>&1
t="$(($(date +%s) * 1000))"
emf="{\"_aws\":{\"Timestamp\":$t,\"CloudWatchMetrics\":[{\"Namespace\":\"ProbeEmf\",
\"Dimensions\":[[\"Service\"]],\"Metrics\":[{\"Name\":\"Orders\",\"Unit\":\"Count\"}]}]},
\"Service\":\"shop\",\"Orders\":4}"
aws logs put-log-events --log-group-name /probe/emf --log-stream-name s --log-events \
  "$(jq -nc --argjson t "$t" --arg m "$(echo "$emf" | tr -d '\n')" '[{timestamp: $t, message: $m}]')" >/dev/null
sleep 5
cw list-metrics --namespace ProbeEmf
check "Orders with Service=shop: the release extracts embedded metric format (or not)"

step "Log alarm and mute rule (new; rare locally)"
cw put-log-alarm --alarm-name probe-log --threshold 1 --comparison-operator \
  GreaterThanOrEqualToThreshold --query-results-to-evaluate 1 --query-results-to-alarm 1 \
  --scheduled-query-configuration '{"QueryString":"fields @message | stats count(*) as c",
  "LogGroupIdentifiers":["/probe/emf"],"ScheduleConfiguration":{"ScheduleExpression":"rate(1 minute)"},
  "AggregationExpression":"c"}'
check "accepted or refused; the shape's members may differ (check the CLI's help first)"
cw describe-alarms --alarm-types LogAlarm --query 'LogAlarms[].[AlarmName,StateValue]'
cw put-alarm-mute-rule --name probe-mute --rule '{"Schedule":{"Expression":"cron(0 2 * * SUN)",
  "Duration":"PT2H"}}' --mute-targets AlarmNames=probe-high
cw list-alarm-mute-rules
cw delete-alarm-mute-rule --alarm-mute-rule-name probe-mute

step "DeleteAlarms: several, a composite's child, one that doesn't exist"
cw delete-alarms --alarm-names probe-high
check "AWS refuses to delete an alarm a composite alarm names (unverified)"
cw delete-alarms --alarm-names probe-any probe-high probe-math probe-missing-notBreaching \
  probe-missing-breaching probe-log
cw delete-alarms --alarm-names does-not-exist
check "AWS answers ResourceNotFound (unverified)"
cw describe-alarms --alarm-types MetricAlarm CompositeAlarm LogAlarm \
  --query '[MetricAlarms[].AlarmName,CompositeAlarms[].AlarmName,LogAlarms[].AlarmName]'
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** as now (DescribeAlarms, PutMetricAlarm, SetAlarmState, ListMetrics,
  GetMetricData, PutMetricData). The alarms on a metric come from DescribeAlarms, already read.
- **Left out:** putting breaching data to test an alarm (evaluation doesn't follow the data
  reliably here), sparklines, several metrics and math on one chart, the alarm wizard in full,
  dashboards. Next iterations.

### Workflows

- See which alarms fire: counts per state, a state filter and a name filter, alarms in ALARM
  first, on Alarms.
- Find a metric by a dimension's value (a queue's name, a function's name), on Metrics.
- From a charted metric, open the alarms that watch it.

### Layouts

A. **The two pages, extended (recommended).** Alarms gain the state buttons and the filter;
   Metrics' filter reaches dimensions; the chart lists its alarms.

B. **One overview page** with alarm counts and recent metrics (AWS's CloudWatch overview).
   A third page for what the two pages show once filtered.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term;
`@aws-sdk/client-cloudwatch` was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/cloudwatch/cloudwatch-data.ts`: counts per state, the state and name filter, a
  metric search over dimension names and values, the alarms on one metric (dimensions in any
  order).
- `alarms-page.tsx`: the state buttons with counts, the name filter. `metrics-page.tsx`: the
  wider search; the chart's alarms, each opening its page.
- Tests: `test/cloudwatch-data.test.ts`. Smoke: the charted metric names smoke-alarm, which
  opens; the alarm list counts it.

Left for the next iteration: testing an alarm with breaching data once evaluation follows it;
sparklines and latest values; several metrics and math on a chart; create alarm from a chart;
the alarm form in full; dashboards.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
