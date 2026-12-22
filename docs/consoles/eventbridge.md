# EventBridge console (`eventbridge`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Application Integration · Custom console: Event buses
(`/eventbridge`: name, description, ARN, create, delete) and a bus's page (`/eventbridge/$bus`:
its rules with state, pattern or schedule and target count; enable, disable, delete; an opened
rule's pattern, edited in place and tested against a sample event, and its targets with what
they send and their delivery, add and remove; create a rule; put one event and see which rules
it matched and where it went; the bus's archives, create, delete and replay)

## Research

### Model

57 operations, all 57 implemented (JSON 1.1, API 2015-10-07). The model binds no model
resources: buses, rules and archives are addressed by name, targets by a rule and an ID.
Nothing a console wants is not implemented.

The nouns that matter for a console:

- EventBus: `ListEventBuses` (paginated, name prefix), `DescribeEventBus` (description, policy,
  dead-letter queue, log configuration, KMS key, created and modified times), `CreateEventBus`
  (with `DeadLetterConfig`, `LogConfig`, `Tags`), `UpdateEventBus`, `DeleteEventBus`; the
  bus's policy through `PutPermission` and `RemovePermission`.
- Rule: `ListRules` (per bus, name prefix, paginated), `DescribeRule` (adds `RoleArn`,
  `ManagedBy`, `CreatedBy`), `PutRule` (creates or replaces: pattern or schedule, state,
  description, role, tags), `EnableRule`, `DisableRule`, `DeleteRule` (refused while the rule
  has targets). `RuleState` has a third value, `ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS`.
- Target: `ListTargetsByRule`, `PutTargets`, `RemoveTargets` (both report failures per entry,
  not as errors), and the reverse lookup `ListRuleNamesByTarget`. A target holds far more than
  the console shows today: `Input` (constant JSON), `InputPath`, `InputTransformer`
  (`InputPathsMap` and `InputTemplate`), `RoleArn`, `RetryPolicy` (`MaximumRetryAttempts`,
  `MaximumEventAgeInSeconds`), `DeadLetterConfig`, `SqsParameters` (`MessageGroupId`, needed
  for a FIFO queue), and parameters for Kinesis, ECS, Batch, Run Command, HTTP, Redshift Data,
  SageMaker pipelines and AppSync.
- Event: `PutEvents` (up to 10 entries: `Source`, `DetailType`, `Detail`, `Resources`, `Time`,
  `EventBusName`, `TraceHeader`; failures per entry), and `TestEventPattern` (a pattern
  against one event, answering `Result`: true or false).
- Archive: `CreateArchive` (a source bus, an optional pattern, retention in days),
  `DescribeArchive` (state, `EventCount`, `SizeBytes`), `ListArchives`, `UpdateArchive`,
  `DeleteArchive`. `ArchiveState`: `ENABLED`, `DISABLED`, `CREATING`, `UPDATING`,
  `CREATE_FAILED`, `UPDATE_FAILED`.
- Replay: `StartReplay` (an archive, a time window, a destination bus, optionally some of its
  rules), `DescribeReplay`, `ListReplays`, `CancelReplay`. `ReplayState`: `STARTING`, `RUNNING`,
  `CANCELLING`, `COMPLETED`, `CANCELLED`, `FAILED`: a console must poll through the first three.
- Tags: `ListTagsForResource`, `TagResource`, `UntagResource` (buses and rules).
- Rare locally: Connection and ApiDestination (HTTP targets with stored credentials), Endpoint
  (global endpoints across regions), partner event sources (`CreatePartnerEventSource`,
  `PutPartnerEvents`, `ActivateEventSource`, …), which SaaS partners call.

Resource types: `AWS::Events::EventBus`, `AWS::Events::EventBusPolicy`, `AWS::Events::Rule`,
`AWS::Events::Archive`, `AWS::Events::Connection`, `AWS::Events::ApiDestination` and
`AWS::Events::Endpoint` are all created.

Related services that AWS's console shows under EventBridge are separate services in the
catalog, each with its own generic console: `scheduler` (EventBridge Scheduler, 12
operations), `pipes` (EventBridge Pipes, 10) and `schemas` (the schema registry, 31). The
catalog also ships `cloudwatchevents` (EventBridge's old name and model, mostly not
implemented) and `eventbridgev2` (26 operations: buses, event sources, subscribers, raw
events). This console stays with `eventbridge`; linking to Scheduler is a plan question.

### Console before iteration 2

Two pages, from `src/frontend/src/features/eventbridge/` and `src/frontend/src/api/eventbridge/`,
with a smoke step (create a rule on the default bus, add a queue target, put an event, see it
in the SQS console):

- **Event buses** (`/eventbridge`): a table of name, description and ARN from `ListEventBuses`
  (all pages); Create event bus (name, description); Delete per custom bus, confirmed, saying
  that its rules must go first.
- **A bus** (`/eventbridge/$bus`, found in `ListEventBuses`): name, ARN and description; a
  rules table (name and description, Enabled or Disabled, the pattern or schedule as one line
  of raw JSON, a target count from one `ListTargetsByRule` per rule); Enable or Disable; Delete,
  which removes the targets first. A row opens to show its targets (ID and ARN; a queue or topic
  ARN links to its console), with Remove and Add target. Add target picks a standard SQS queue
  or SNS topic of the instance (and adds a policy statement letting the rule send, as AWS's
  console does), or takes any ARN as text; the target's ID comes from the ARN's name. Create
  rule: name, description, and a JSON pattern (default `{"source": ["my.app"]}`) or, on the
  default bus only, a schedule. Put events: one event (source, detail type, detail JSON), then
  each entry's event ID or error.

What's missing or awkward, measured against the use cases below:

- **Seeing events:** nothing shows the events on a bus. EventBridge has no operation that
  lists events, so a person sees one only if a rule they made sends it somewhere they can read
  (an SQS queue, then the SQS console). There's no "watch this bus".
- **After putting an event:** the dialog says "Matching rules have sent it to their targets"
  without saying which rules matched, or where it went. `TestEventPattern` could tell, rule by
  rule, before or after the put.
- **Testing a pattern:** no `TestEventPattern` anywhere: no way to check a pattern against a
  sample event while writing a rule, or to ask why an event didn't match.
- **Putting events:** one event at a time; no `Resources` or `Time`; no starting point for a
  realistic event (the shape of an S3 or scheduled event, or the last event put); no repeat.
- **A rule's details:** the pattern is a single line of raw JSON in a table cell, hard to read
  when a stack writes a long one; no role, `ManagedBy` (archives and other services make
  managed rules), `CreatedBy` or tags; no editing a rule's pattern, schedule or description
  (`PutRule` replaces), so fixing a pattern means deleting and recreating it with its targets.
- **A target's details:** only ID and ARN. A stack's targets almost always carry an input
  transformer, an input path, a retry policy, a dead-letter queue or a role, and none of them
  shows. Add target can't set any of them, nor a FIFO queue's message group (FIFO queues and
  topics are left out of the pickers), and offers no picker for a Lambda function, a log group
  or another bus, though those consoles exist.
- **The bus itself:** no `DescribeEventBus`: its policy (who may put events), dead-letter
  queue, log configuration and created time don't show, and nothing can be edited
  (`UpdateEventBus`, `PutPermission`). The buses list has no rule counts.
- **Reset:** deleting a bus means deleting each rule first, by hand; no "delete with its rules".
- **Archives and replays:** nothing; they're in the generic console only.
- **From the other side:** no "which rules send here" (`ListRuleNamesByTarget`) for a queue,
  topic or function, from those consoles or from here.
- **Small things:** no copy buttons for ARNs; the pattern field is a plain textarea with no
  formatting; Create rule offers a schedule without saying that AWS now calls scheduled rules
  legacy and recommends EventBridge Scheduler (the separate `scheduler` service here).

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| PutEvents | 1,988 | 11,216 (`put_events(` with "events") |
| DeleteRule | 398 | |
| ListRules | 375 | |
| CreateConnection | 301 (inflated: Glue, CodeStar and others have one too) | |
| PutRule | 279 | 8,352 |
| PutTargets | 255 | 4,928 |
| CreateEventBus | 175 | |
| ListTargetsByRule | 173 | |
| RemoveTargets | 169 | |
| DescribeRule | 162 | |
| DescribeEventBus | 146 | |
| ListEventBuses | 140 | |
| CreateArchive | 129 | |
| EnableRule | 122 | |
| DisableRule | 122 | |
| DeleteEventBus | 119 | |
| StartReplay | 107 | |
| TestEventPattern | 88 | 281 |
| ListRuleNamesByTarget | 80 | |
| CreateApiDestination | 51 | |
| UpdateEventBus | 47 | |

Counts are GitHub's estimates, with forks, vendored code and tests. PutEvents stands far
above the rest: code puts events; rules, targets and buses mostly come from infrastructure
code (the CDK, CloudFormation, Terraform), which doesn't show up as SDK calls. The management
operations' counts are inflated by test setup and teardown.

- **AWS's SDK examples** (JavaScript v3, read from the code library page): three actions,
  PutEvents, PutRule and PutTargets, and one scenario: a Lambda function invoked by a
  scheduled rule (a cron expression).
  [javascript_3_eventbridge_code_examples](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_eventbridge_code_examples.html)
- **The CDK** (`aws_events` and `aws_events_targets`): `events.Rule` with `eventPattern` or
  `schedule` and `targets` (an `AWS::Events::Rule` with its targets inline); `rule.addTarget`
  with a `RuleTargetInput` (an input or input transformer); every AWS construct's `onXxx`
  helper (`repo.onCommit`, `bucket.onCloudTrailEvent`, …) makes a rule; `events.EventBus`
  with `deadLetterQueue`, `kmsKey`, `logConfig` (`includeDetail`, `level`), `archive(…)`
  (an `AWS::Events::Archive`, with a pattern and retention) and `grantPutEventsTo`;
  `EventBusPolicy`, `Archive`, `Connection` and `ApiDestination` constructs; `Match` helpers
  for patterns (`prefix`, `anythingBut`, `wildcard`, `equalsIgnoreCase`, numeric). Targets:
  Lambda, CloudWatch log group, CodeBuild, CodePipeline, Step Functions, Batch, API Gateway
  (REST and HTTP), AWS API, API destination, AppSync, another bus, Firehose, ECS task, Redshift
  query, SQS queue (`messageGroupId` for FIFO) and SNS topic. Most targets take a
  `deadLetterQueue` and retry settings (`retryAttempts`, `maxEventAge`). The log group target
  makes a custom resource (for the log group's resource policy, unverified), which AWS Emulator UI's
  Deploy page may strip; the rest need none.
  [aws_events readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_events-readme.html),
  [aws_events_targets readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_events_targets-readme.html)
- **AWS's guide** recommends EventBridge Scheduler over scheduled rules, which it calls a
  legacy feature, and notes a rule has at most five targets and a bus 300 rules by default.
  [eb-what-is-how-it-works-concepts](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-what-is-how-it-works-concepts.html)

So a deployed stack typically leaves: custom buses (some with a dead-letter queue, a policy or
logging), rules with long patterns, targets with input transformers, retry policies and
dead-letter queues, an archive or two, and managed rules made by other services.

Tiers:

- **Core:** PutEvents; ListEventBuses, ListRules, ListTargetsByRule (seeing what a stack
  made); PutRule, PutTargets, RemoveTargets, DeleteRule, CreateEventBus, DeleteEventBus;
  EnableRule and DisableRule (cutting a flow while debugging); DescribeRule and
  DescribeEventBus. The top of the counts, the SDK examples, and the console as it is.
- **Common:** TestEventPattern (low counts, but it answers "why didn't my rule fire?", and
  AWS's console puts it in the rule builder and a sandbox); archives and replays
  (CreateArchive 129, StartReplay 107; the CDK's `bus.archive`; replaying after a fix is
  their point); ListRuleNamesByTarget (80; "who sends here"); UpdateEventBus, PutPermission and
  RemovePermission (what a stack set on a bus); tags (cheap to show).
- **Rare or production-only:** connections and API destinations (they call real HTTP
  endpoints with stored credentials; a stack may create them, so a read-only list is enough),
  global endpoints (cross-region failover), partner event sources and PutPartnerEvents (SaaS
  partners), DeauthorizeConnection. They stay reachable from the generic console.

### Use cases

For a person running the emulator locally, most frequent first:

1. Trigger a flow: put an event like the one their code or another service sends (their app's
   event, or an S3, scheduled or other AWS-shaped event), see which rules matched and where it
   went, then follow it into the target's console (a queue's messages, a function's logs).
2. Watch a bus: see the events their code puts while it runs, with source, detail type, time
   and detail, without wiring a queue to a catch-all rule by hand.
3. Debug a rule that didn't fire: check that it's enabled, read its pattern formatted, test it
   against the event they expected to match (and against a real one they saw), and fix it in
   place.
4. Inspect what a stack created: its buses, rules (patterns, schedules, managed rules) and
   every target's settings: input transformer, input path, retry policy, dead-letter queue,
   role, message group.
5. Cut or reroute a flow while testing: disable a rule, add or remove a target (often a queue
   or log group to watch), point a rule at another bus.
6. Replay: archive a bus's events, then replay a time window after fixing a consumer, and
   watch the replay finish.
7. Reset state: delete a bus with its rules and targets, or delete test rules.
8. Check a bus's settings: who may put events (its policy), its dead-letter queue and logging.
9. Hand a bus or rule to other code: copy its name or ARN.

### How AWS presents it

Researched 2026-12-18 from the EventBridge user guide and AWS's announcements; items marked
(unverified) come from general knowledge of the console, not from a page read.

- **Navigation:** Event buses, Rules, Archives, Replays, Pipes, Scheduler (schedules and
  schedule groups), Schema registry, Global endpoints, API destinations and connections;
  "Developer resources" holds the Sandbox (only Event buses, Archives, Replays, the Sandbox
  and Developer resources are confirmed by pages read).
- **Event buses:** "Custom event bus" > "Create event bus". The form: name; encryption (AWS
  owned key by default, or a customer managed key with a dead-letter queue for events that
  fail encryption); "Logs - optional" (destination CloudWatch Logs by default, Firehose or S3;
  "Log level", `ERROR` by default; "Include detail data"); then optional features:
  "Resource-based policy" (JSON, with "Load template"), "Archives" (Enabled, a name; retention
  and pattern only later), "Schema discovery", "Tags".
  [create-event-bus](https://docs.aws.amazon.com/eventbridge/latest/userguide/create-event-bus.html)
- **A bus's page:** a Rules tab listing the bus's rules (added in April 2024), and "Send
  events" for test events. Other tabs, such as the policy, tags and logging (unverified).
  [console enhancements](https://aws.amazon.com/about-aws/whats-new/2024/04/amazon-eventbridge-console-enhancements),
  [logging blog](https://aws.amazon.com/blogs/aws/monitor-and-debug-event-driven-applications-with-new-amazon-eventbridge-logging)
- **Rules list:** name, status, type (standard or scheduled), description (unverified as
  columns); enable, disable, edit, delete actions (unverified).
- **A rule's page:** an event pattern, its targets and a Monitoring tab whose metrics include
  ThrottledRules, InvocationsSentToDlq and DeadLetterInvocations; tags (unverified).
  [console enhancements](https://aws.amazon.com/about-aws/whats-new/2024/04/amazon-eventbridge-console-enhancements)
- **Create rule:** "Enhanced Builder" (a canvas) or "Advanced Builder" (JSON). Choose events:
  "AWS Service Events" or "Custom Events", searchable, dropped onto "Triggering Events", which
  then shows the event's schema (Tree, Code, Info), a sample event and an "Event pattern
  (filter)" matching it. Filters are added from the schema tree (an operator and a value per
  attribute) or typed as JSON. "Run Test" checks a sample or "your own event" against the
  pattern and says whether it matches. Targets (one to five): another bus, an API
  destination, or one of an AWS service's, such as a queue or topic; per target, "Input
  transformation" ("Part of the matched events", "Constant (JSON text)", "Input
  transformer"). Last, "Configure": name, description, bus, "Active", tags. Since January
  2025 the builder lists every AWS service event's source and detail type, searchable.
  [eb-create-rule-visual](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-create-rule-visual.html),
  [event source discovery](https://aws.amazon.com/about-aws/whats-new/2025/01/amazon-eventbridge-event-source-discovery-console)
- **Sandbox** (Developer resources > Sandbox > Event pattern): a sample event (AWS events,
  partner events, or "Enter my own", with "Copy" to start from a sample); a pattern from a
  schema or typed JSON; "Test pattern" says whether the event matches; "Copy", "Prettify";
  "Create rule with pattern" opens Create rule with the pattern filled in.
  [eb-event-pattern-sandbox](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-event-pattern-sandbox.html)
- **Targets' delivery settings:** retry policy and dead-letter queue (a standard SQS queue).
  When the console adds a queue as a target or dead-letter queue, it adds the queue policy
  for EventBridge; through the API the person must. A dead-lettered message carries
  `RULE_ARN`, `TARGET_ARN`, `ERROR_CODE`, `ERROR_MESSAGE`, `EXHAUSTED_RETRY_CONDITION` and
  `RETRY_ATTEMPTS` as attributes.
  [eb-rule-dlq](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-rule-dlq.md)
- **Send events:** source, detail type, detail and resources per event, several per send
  (unverified as labels). PutEvents takes up to 10 entries, reports each entry's ID or error,
  and returns 200 without a failure when the bus doesn't exist.
  [eb-putevents](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-putevents.html)
- **Archives:** "Create archive": name, description, source bus, "Retention period"
  ("Indefinite" or days), an optional pattern (with "Test pattern"), encryption; the count
  of archived events is `DescribeArchive`'s `EventCount`.
  [eb-archives](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-archives.html),
  [eb-tutorial-archive-replay](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-tutorial-archive-replay.html)
- **Replays:** "Start new replay" (from Replays, or "Replay" on an archive): name,
  description, "Source" (the archive), "All rules" or "Specify rules", "Replay time frame"
  (start and end date, time and time zone). Replays go only to the bus the events came from.
  The status column and its states (unverified as shown).
  [eb-replay-archived-event](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-replay-archived-event.html)
- **Logging** (since July 2025): a bus logs each event's way through: receipt, rule matching,
  each invocation attempt and its outcome (`EVENT_RECEIPT` … `SUCCESS`,
  `INVOCATION_FAILURE`), with the rule, target, attempt count, latency and, at Trace with
  detail, the event itself. Logs go to CloudWatch Logs, Firehose or S3; the console has no
  logs page of its own.
  [logging blog](https://aws.amazon.com/blogs/aws/monitor-and-debug-event-driven-applications-with-new-amazon-eventbridge-logging)

### How others present it

- **Google Cloud Eventarc Advanced:** a bus per region; a pipeline joins an enrollment (a CEL
  filter on the bus, like `message.type == "hello-world-type"`) to a destination, with an
  "Event mediation" step for transformation in between, created in one form. Publishing is
  from the CLI, and delivery is checked in the destination's logs. Worth taking: the filter,
  the transformation and the destination shown as one route, read left to right.
  [publish-events-create-bus-console](https://docs.cloud.google.com/eventarc/advanced/docs/quickstarts/publish-events-create-bus-console)
- **Azure Event Grid:** a topic's page lists its event subscriptions; a subscription's page
  has Filters (event types, subject begins or ends with, filters on the event's data) and
  delivery settings; charts of published events per topic, and per subscription General,
  Error and Latency metrics over a chosen time range. The Event Grid Viewer sample is a small
  web app that shows events "in near-real time" when registered as a subscription's endpoint.
  Worth taking: per-route delivery counts; a live viewer as just another subscriber.
  [create-view-manage-event-subscriptions](https://learn.microsoft.com/en-my/azUre/event-grid/create-view-manage-event-subscriptions),
  [monitor-event-delivery](https://learn.microsoft.com/azure/event-grid/monitor-event-delivery),
  [azure-event-grid-viewer](https://learn.microsoft.com/en-us/samples/azure-samples/azure-event-grid-viewer/azure-event-grid-viewer)
- **LocalStack's resource browser:** lists buses with their ARNs and policies; creates rules
  (name, description, pattern, schedule, state, role, tags); "triggers" events (source, bus,
  detail, resources, detail type, trace header); deletes buses. Nothing to see events with.
  [localstack events](https://docs.localstack.cloud/aws/services/events/)
- **eventbridge-cli** (a terminal tool): listens to a bus by putting a rule on it that sends
  to an SQS queue it polls (`EventBus --> EventBridge Rule --> SQS <-- poller`), printing each
  event, pretty JSON on request; the bus and the pattern are options, the default pattern
  matching any source but its own. A catch-all pattern can be `{"source": [{"prefix": ""}]}`.
  Worth taking: watching a bus is a temporary rule and queue the tool owns and removes.
  [eventbridge-cli](https://github.com/nickste/eventbridge-cli),
  [catch all events](https://dev.to/aws-builders/3-ways-to-catch-all-the-events-going-through-the-eventbridge-event-bus-aja)

Not confirmed from docs: AWS's rule list columns and rule page tabs, LocalStack's screens,
Azure's subscription list columns.

Ideas ranked for a person running the emulator locally:

1. **Watch a bus:** a live list of the events on it (time, source, detail type, a detail
   preview, formatted JSON when chosen), from a temporary catch-all rule and queue that the
   console makes on "Watch" and removes on "Stop" (eventbridge-cli, Azure's viewer). This
   needs a design decision: the console would create and own stack-like things on the
   person's instance, which no console does yet, and may need an ontology word.
2. **Put events, then say where they went:** after a put, list each rule on the bus with
   whether `TestEventPattern` matched the event, and its targets, linking to their consoles;
   put several entries; start from a template (the last event, a scheduled event, an S3 or
   other AWS-shaped event) (AWS's Send events, and new).
3. **Test a pattern:** beside a rule's pattern, an event to test against and a clear match or
   no match (AWS's Run Test and Sandbox); also from a watched event ("would this rule match
   it?").
4. **A rule's page or panel:** the pattern formatted, editable in place (`PutRule`); targets
   with their input (transformer, path, constant), retry policy, dead-letter queue, role and
   message group, readable; managed rules marked (AWS's rule page; Eventarc's route read left
   to right: filter, transformation, destination).
5. **Add target, fuller:** pickers for a Lambda function, a log group and another bus besides
   queues and topics; FIFO with a message group; input transformer, retry and dead-letter
   queue (with its policy added, as AWS's console does).
6. **Archives and replays:** an archive's count and state on its bus; start a replay for a
   window, polling while `STARTING` or `RUNNING` (AWS).
7. **The bus's settings:** policy, dead-letter queue, logging, tags, created time; rule counts
   on the buses list; delete a bus with its rules, confirmed (AWS's form, read back).
8. **Who sends here:** in the SQS, SNS and Lambda consoles, the rules targeting them
   (`ListRuleNamesByTarget` per bus), linking back.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **Buses:** ListEventBuses (prefix, paging), DescribeEventBus, CreateEventBus (with description
  and tags), UpdateEventBus (description, log config, dead-letter queue), PutPermission and the
  bus's Policy; DeleteEventBus refuses a bus with rules, DeleteRule a rule with targets.
- **Rules:** patterns read back as written; schedules only on the default bus; invalid patterns
  refused (`InvalidEventPatternException`); a five-field cron refused.
- **TestEventPattern evaluates every operator tried:** exact, prefix, anything-but, numeric
  ranges, exists, wildcard, equals-ignore-case and `$or`; an event missing its envelope fields is
  refused. So the console can say which rules an event matches by asking the instance.
- **Targets:** input path and input transformer reach the queue as AWS would shape them; retry
  policy and dead-letter queue read back; a FIFO target needs SqsParameters; bus-to-bus needs a
  RoleArn. A disabled rule delivers nothing. A queue without a policy letting EventBridge send
  got nothing (as AWS). A CloudWatch Logs target got nothing in this run.
- **PutEvents** reports failures per entry (`MalformedDetail`, a missing DetailType, an `aws.*`
  source); more than 10 entries fail the call.
- **Archives and replays work:** an archive counts the matching events; StartReplay goes
  STARTING to COMPLETED and redelivers with a `replay-name` field; cancel answers CANCELLING.
- **A scheduled rule fires** every minute on the default bus (Scheduled Event, source
  `aws.events`). ListRuleNamesByTarget finds the rules sending to a queue. Connections and API
  destinations go AUTHORIZED.

The desktop smoke test already drives one flow (a rule on the default bus, a queue target with
the console's policy statement, one event, the message in the SQS console), so delivery to a
queue worked on the release CI last ran; nothing else has been checked against the emulator.

What the probe should look for, from the model and AWS's docs:

- The delivered envelope: `version`, `id`, `detail-type`, `source`, `account`, `time`,
  `region`, `resources` and `detail`, as AWS sends it; this is what a watch list would show.
- Targets' settings: whether `InputPath`, `InputTransformer`, `RetryPolicy` and
  `DeadLetterConfig` read back from `ListTargetsByRule`, and whether the input path and
  transformer are applied on delivery. A console must not show a transformer as working if the
  emulator ignores it.
- Policies: whether a queue target without a policy letting EventBridge send still gets the
  event (AWS drops it). If the emulator doesn't check, the console's "let the rule send"
  switch still matters for AWS parity, and its help text should say so.
- `TestEventPattern`: true and false, and each operator the CDK's `Match` makes (`prefix`,
  `anything-but`, `numeric`, `exists`, `wildcard`, `equals-ignore-case`, `$or`); and whether
  it refuses an event missing AWS's required fields (`id`, `account`, `source`, `time`,
  `region`, `resources`, `detail-type`). The "where did it go" idea depends on this matching
  the emulator's own delivery.
- `PutEvents` failures per entry: detail that isn't JSON (`MalformedDetail`), a missing detail
  type, an `aws.*` source (`NotAuthorizedForSourceException`), a bus that doesn't exist (AWS:
  not counted as failed), and 11 entries (AWS: refused).
- Rules: a schedule on a custom bus refused; an invalid pattern refused; a sixth target
  refused; a FIFO queue target without a message group refused; `DisableRule` stopping
  delivery; `DeleteRule` refused while it has targets; whether a scheduled rule fires
  (`rate(1 minute)`, with source `aws.events` and detail type `Scheduled Event`), and whether a
  five-field cron is refused.
- Other targets: a CloudWatch Logs log group, and another bus (custom to default).
- `ListRuleNamesByTarget`; `PutPermission` and `RemovePermission` showing in
  `DescribeEventBus`'s `Policy`; `UpdateEventBus` reading back its log configuration and
  dead-letter queue; tags on buses and rules; `ListEventBuses` and `ListRules` paging.
- Archives: state (`CREATING`, then `ENABLED`?), `EventCount` and `SizeBytes` growing, the
  managed rule AWS adds (`Events-Archive-<name>`, `ManagedBy`), and whether deleting the
  archive removes it. These are the ones most likely to be thin.
- Replays: `STARTING`, `RUNNING`, `COMPLETED` with `EventLastReplayedTime`; the replayed event
  delivered again with a `replay-name` field; `CancelReplay`.
- `DeleteEventBus` on a bus with rules: the console says the emulator refuses; check what
  AWS documents and what 1.0.1296 does. The default bus can't be deleted.
- Connections and API destinations: create, state, list (read-only in a console at most).

The probe script, to run (then run again on a new release):

```sh
#!/usr/bin/env bash
# Probes EventBridge on a throwaway emulator: the core and common operations
# in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-eventbridge.sh
# Takes about three minutes: it waits for a scheduled rule and a replay.
set -uo pipefail

ev() { aws events "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
tmp="$(mktemp -d)"
bus=probe-bus
account="$(aws sts get-caller-identity --query Account --output text)"
region="$(aws configure get region || echo us-east-1)"
bus_arn="arn:aws:events:$region:$account:event-bus/$bus"

# A queue that any rule of this account may send to; prints its URL.
queue() {
  local url arn
  url="$(aws sqs create-queue --queue-name "$1" --output json | jq -r .QueueUrl)"
  arn="$(aws sqs get-queue-attributes --queue-url "$url" --attribute-names QueueArn \
    --output json | jq -r .Attributes.QueueArn)"
  if [ "${2:-}" != no-policy ]; then
    jq -n --arg arn "$arn" --arg src "arn:aws:events:$region:$account:rule/*" '{Policy: ({
      Version: "2012-10-17",
      Statement: [{Effect: "Allow", Principal: {Service: "events.amazonaws.com"},
        Action: "sqs:SendMessage", Resource: $arn,
        Condition: {ArnLike: {"aws:SourceArn": $src}}}]} | tojson)}' >"$tmp/policy.json"
    aws sqs set-queue-attributes --queue-url "$url" --attributes "file://$tmp/policy.json"
  fi
  echo "$url"
}
arn_of() {
  aws sqs get-queue-attributes --queue-url "$1" --attribute-names QueueArn \
    --output json | jq -r .Attributes.QueueArn
}
# Every message in a queue, received and deleted: body and message attributes.
drain() {
  local out
  for _ in 1 2 3; do
    out="$(aws sqs receive-message --queue-url "$1" --max-number-of-messages 10 \
      --message-attribute-names All --wait-time-seconds 2 --output json)"
    [ -z "$out" ] && return
    echo "$out" | jq -c '.Messages[] | {Body, MessageAttributes}'
    echo "$out" | jq -r '.Messages[].ReceiptHandle' | while read -r h; do
      aws sqs delete-message --queue-url "$1" --receipt-handle "$h"
    done
  done
}

step "ListEventBuses, DescribeEventBus default"
ev list-event-buses
ev describe-event-bus --name default
check "default bus listed, with Arn; CreationTime and LastModifiedTime present"

step "CreateEventBus with a description and tags; again (AWS: ResourceAlreadyExistsException)"
ev create-event-bus --name "$bus" --description "probe bus" --tags Key=env,Value=dev
ev create-event-bus --name "$bus"
ev describe-event-bus --name "$bus"
ev list-tags-for-resource --resource-arn "$bus_arn"

step "UpdateEventBus: description, log config and a dead-letter queue"
bus_dlq="$(queue probe-bus-dlq)"
ev update-event-bus --name "$bus" --description "updated" \
  --log-config IncludeDetail=FULL,Level=TRACE --dead-letter-config "Arn=$(arn_of "$bus_dlq")"
ev describe-event-bus --name "$bus"
check "Description, LogConfig and DeadLetterConfig read back; LastModifiedTime moved"

step "ListEventBuses with NamePrefix and Limit 1 (paging)"
ev create-event-bus --name probe-bus-2 >/dev/null
ev list-event-buses --name-prefix probe --limit 1
check "one bus and a NextToken"

step "PutRule with a pattern on the custom bus; DescribeRule; ListRules with a prefix"
pattern='{"source":["probe.app"],"detail":{"kind":["order"]}}'
ev put-rule --name orders --event-bus-name "$bus" --event-pattern "$pattern" \
  --description "orders to the queue" --tags Key=team,Value=probe
ev describe-rule --name orders --event-bus-name "$bus"
check "EventPattern read back as written, State ENABLED, EventBusName, CreatedBy"
ev list-rules --event-bus-name "$bus" --name-prefix ord

step "PutRule with a schedule on a custom bus (AWS: ValidationException, default bus only)"
ev put-rule --name sched --event-bus-name "$bus" --schedule-expression "rate(1 minute)"

step "PutRule with an invalid pattern (AWS: InvalidEventPatternException)"
ev put-rule --name bad --event-bus-name "$bus" --event-pattern '{"source":"not-a-list"}'

step "PutTargets: plain, an input path, an input transformer, and retry plus a dead-letter queue"
q_plain="$(queue probe-plain)"
q_path="$(queue probe-path)"
q_xform="$(queue probe-xform)"
q_dlq="$(queue probe-dlq)"
jq -n --arg plain "$(arn_of "$q_plain")" --arg path "$(arn_of "$q_path")" \
  --arg xform "$(arn_of "$q_xform")" --arg dlq "$(arn_of "$q_dlq")" '[
  {Id: "plain", Arn: $plain,
   RetryPolicy: {MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 120},
   DeadLetterConfig: {Arn: $dlq}},
  {Id: "path", Arn: $path, InputPath: "$.detail"},
  {Id: "xform", Arn: $xform, InputTransformer: {
    InputPathsMap: {id: "$.detail.id", src: "$.source"},
    InputTemplate: "{\"order\": <id>, \"from\": <src>}"}}]' >"$tmp/targets.json"
ev put-targets --rule orders --event-bus-name "$bus" --targets "file://$tmp/targets.json"
ev list-targets-by-rule --rule orders --event-bus-name "$bus"
check "FailedEntryCount 0; every field reads back:"
check "InputPath, InputTransformer, RetryPolicy, DeadLetterConfig"

step "PutTargets: a sixth target, and a FIFO queue without SqsParameters"
for i in 4 5 6; do
  ev put-targets --rule orders --event-bus-name "$bus" \
    --targets "Id=extra$i,Arn=$(arn_of "$q_plain")" | jq -c '{FailedEntryCount, FailedEntries}'
done
check "AWS: the sixth target fails (LimitExceededException: five targets per rule)"
ev remove-targets --rule orders --event-bus-name "$bus" --ids extra4 extra5 extra6 >/dev/null
fifo="$(aws sqs create-queue --queue-name probe.fifo --attributes FifoQueue=true \
  --output json | jq -r .QueueUrl)"
ev put-targets --rule orders --event-bus-name "$bus" --targets "Id=fifo,Arn=$(arn_of "$fifo")"
check "AWS: a FIFO target without a message group fails in FailedEntries"
ev remove-targets --rule orders --event-bus-name "$bus" --ids fifo >/dev/null

step "TestEventPattern: a match, a miss, and the operators"
event='{"id":"1","account":"'"$account"'","source":"probe.app","time":"2026-12-18T10:00:00Z",
"region":"'"$region"'","resources":[],"detail-type":"Order placed",
"detail":{"kind":"order","id":42,"total":19.5,"note":"rush delivery"}}'
for p in "$pattern" \
  '{"source":["other.app"]}' \
  '{"source":[{"prefix":"probe."}]}' \
  '{"source":[{"anything-but":["other.app"]}]}' \
  '{"detail":{"total":[{"numeric":[">",10,"<=",20]}]}}' \
  '{"detail":{"missing":[{"exists":false}]}}' \
  '{"detail":{"note":[{"wildcard":"rush*"}]}}' \
  '{"detail":{"note":[{"equals-ignore-case":"RUSH DELIVERY"}]}}' \
  '{"$or":[{"source":["nope"]},{"detail-type":["Order placed"]}]}'; do
  printf '%s -> ' "$p"
  ev test-event-pattern --event-pattern "$p" --event "$event" | tr -d '\n '
  echo
done
check "true, false, then true for every operator; an unknown operator fails"
ev test-event-pattern --event-pattern "$pattern" --event '{"source":"probe.app"}'
check "AWS: an event without id, account, time, region, resources or detail-type is refused"

step "PutEvents: one matching event and one that doesn't match"
jq -n --arg bus "$bus" '[
  {EventBusName: $bus, Source: "probe.app", DetailType: "Order placed",
   Detail: ({kind: "order", id: 42} | tojson), Resources: ["arn:aws:s3:::probe"]},
  {EventBusName: $bus, Source: "probe.app", DetailType: "Order placed",
   Detail: ({kind: "refund", id: 43} | tojson)}]' >"$tmp/entries.json"
ev put-events --entries "file://$tmp/entries.json"
sleep 2
echo "plain:"; drain "$q_plain"
check "one message, the whole envelope: version, id, detail-type, source, account, time,"
check "region, resources (the one given), detail"
echo "path:"; drain "$q_path"
check "one message: only the detail object"
echo "xform:"; drain "$q_xform"
check "one message: {\"order\": 42, \"from\": \"probe.app\"}"

step "PutEvents failures, reported per entry (FailedEntryCount, ErrorCode)"
jq -n --arg bus "$bus" '[
  {EventBusName: $bus, Source: "probe.app", DetailType: "x", Detail: "not json"},
  {EventBusName: $bus, Source: "probe.app", Detail: "{}"},
  {EventBusName: $bus, Source: "aws.s3", DetailType: "x", Detail: "{}"},
  {EventBusName: "no-such-bus", Source: "probe.app", DetailType: "x", Detail: "{}"}]' \
  >"$tmp/bad.json"
ev put-events --entries "file://$tmp/bad.json"
check "AWS: MalformedDetail; a missing DetailType refused;"
check "NotAuthorizedForSourceException for an aws.* source;"
check "a bus that doesn't exist is NOT counted as failed (AWS's docs say so)"
jq -n --arg bus "$bus" \
  '[range(11) | {EventBusName: $bus, Source: "probe.app", DetailType: "x", Detail: "{}"}]' \
  >"$tmp/eleven.json"
ev put-events --entries "file://$tmp/eleven.json"
check "AWS: 11 entries fail the call (10 at most)"

step "DisableRule: a matching event goes nowhere; EnableRule"
ev disable-rule --name orders --event-bus-name "$bus"
ev describe-rule --name orders --event-bus-name "$bus" --query State
ev put-events --entries "file://$tmp/entries.json" | jq -c .FailedEntryCount
sleep 2; echo "plain:"; drain "$q_plain"
check "nothing delivered while disabled"
ev enable-rule --name orders --event-bus-name "$bus"

step "A queue target without a policy letting EventBridge send (AWS drops the event)"
q_nopol="$(queue probe-no-policy no-policy)"
ev put-targets --rule orders --event-bus-name "$bus" --targets "Id=nopol,Arn=$(arn_of "$q_nopol")"
ev put-events --entries "file://$tmp/entries.json" | jq -c .FailedEntryCount
sleep 2; echo "no-policy:"; drain "$q_nopol"
check "AWS: nothing arrives. Does the emulator check the queue's policy? (the console adds one)"
echo "plain:"; drain "$q_plain" >/dev/null
ev remove-targets --rule orders --event-bus-name "$bus" --ids nopol >/dev/null

step "A CloudWatch Logs target"
aws logs create-log-group --log-group-name /aws/events/probe 2>&1
lg_arn="arn:aws:logs:$region:$account:log-group:/aws/events/probe"
ev put-targets --rule orders --event-bus-name "$bus" --targets "Id=logs,Arn=$lg_arn"
ev put-events --entries "file://$tmp/entries.json" | jq -c .FailedEntryCount
sleep 3
aws logs filter-log-events --log-group-name /aws/events/probe --output json 2>&1 |
  jq -c '.events[]?.message' | head -3
check "the event's envelope as a log event"
ev remove-targets --rule orders --event-bus-name "$bus" --ids logs >/dev/null

step "Another bus as a target: custom bus to default bus, caught by a rule there"
q_default="$(queue probe-default)"
ev put-rule --name from-probe-bus --event-pattern '{"source":["probe.app"]}' >/dev/null
ev put-targets --rule from-probe-bus --targets "Id=q,Arn=$(arn_of "$q_default")" >/dev/null
ev put-targets --rule orders --event-bus-name "$bus" \
  --targets "Id=default-bus,Arn=arn:aws:events:$region:$account:event-bus/default"
ev put-events --entries "file://$tmp/entries.json" | jq -c .FailedEntryCount
sleep 3; echo "default bus's queue:"; drain "$q_default"
check "the event arrives through the default bus (AWS may need a RoleArn for bus-to-bus)"
drain "$q_plain" >/dev/null
ev remove-targets --rule orders --event-bus-name "$bus" --ids default-bus >/dev/null

step "ListRuleNamesByTarget: the rules that send to a queue"
ev list-rule-names-by-target --target-arn "$(arn_of "$q_plain")" --event-bus-name "$bus"
check "[orders]"

step "PutPermission, DescribeEventBus Policy, RemovePermission"
ev put-permission --event-bus-name "$bus" --action events:PutEvents --principal 111122223333 \
  --statement-id probe-statement
ev describe-event-bus --name "$bus" --query Policy
ev remove-permission --event-bus-name "$bus" --statement-id probe-statement
ev describe-event-bus --name "$bus" --query Policy

step "Archive: CreateArchive with a pattern, DescribeArchive, the managed rule"
ev create-archive --archive-name probe-archive --event-source-arn "$bus_arn" \
  --event-pattern '{"source":["probe.app"]}' --retention-days 1 --description "probe"
ev describe-archive --archive-name probe-archive
check "State ENABLED (after CREATING?), EventCount 0, SizeBytes, RetentionDays 1"
ev list-rules --event-bus-name "$bus" --query 'Rules[].[Name,ManagedBy]'
check "AWS adds a managed rule (Events-Archive-probe-archive, ManagedBy events.amazonaws.com)"
start="$(date -u -d '-1 minute' +%Y-%m-%dT%H:%M:%SZ)"
ev put-events --entries "file://$tmp/entries.json" | jq -c .FailedEntryCount
sleep 5
drain "$q_plain" >/dev/null
ev describe-archive --archive-name probe-archive \
  --query '{State:State,EventCount:EventCount,SizeBytes:SizeBytes}'
ev list-archives --event-source-arn "$bus_arn"
check "EventCount 2 (both events match the archive's pattern); AWS says it may lag"

step "StartReplay, DescribeReplay until it ends, the replayed event in the queue"
sleep 5
end="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
ev start-replay --replay-name probe-replay --event-source-arn \
  "arn:aws:events:$region:$account:archive/probe-archive" \
  --event-start-time "$start" --event-end-time "$end" --destination "Arn=$bus_arn"
for _ in $(seq 1 12); do
  state="$(aws events describe-replay --replay-name probe-replay --output json | jq -r .State)"
  echo "$state"
  case "$state" in COMPLETED | FAILED | CANCELLED) break ;; esac
  sleep 5
done
ev describe-replay --replay-name probe-replay
check "STARTING, RUNNING, COMPLETED; EventLastReplayedTime set"
sleep 2; echo "plain after replay:"; drain "$q_plain"
check "the order event again, with a replay-name field in its envelope"
ev list-replays --name-prefix probe
ev start-replay --replay-name probe-replay-2 --event-source-arn \
  "arn:aws:events:$region:$account:archive/probe-archive" \
  --event-start-time "$start" --event-end-time "$end" --destination "Arn=$bus_arn" >/dev/null
ev cancel-replay --replay-name probe-replay-2
ev describe-replay --replay-name probe-replay-2 --query State

step "A scheduled rule on the default bus fires (waits 70 s)"
q_sched="$(queue probe-sched)"
ev put-rule --name every-minute --schedule-expression "rate(1 minute)"
ev put-targets --rule every-minute --targets "Id=q,Arn=$(arn_of "$q_sched")" \
  --query FailedEntryCount
sleep 70
echo "scheduled:"; drain "$q_sched"
check "at least one event: source aws.events, detail-type Scheduled Event,"
check "resources holding the rule's ARN"
ev put-rule --name bad-cron --schedule-expression "cron(0 12 * * *)"
check "AWS: a five-field cron fails (ValidationException: six fields, with ? in one)"

step "Connection and API destination (rare locally; the CDK can create them)"
ev create-connection --name probe-conn --authorization-type API_KEY \
  --auth-parameters 'ApiKeyAuthParameters={ApiKeyName=x-api-key,ApiKeyValue=probe}'
ev describe-connection --name probe-conn --query '{State:ConnectionState,Arn:ConnectionArn}'
conn_arn="$(aws events describe-connection --name probe-conn --output json | jq -r .ConnectionArn)"
ev create-api-destination --name probe-dest --connection-arn "$conn_arn" \
  --invocation-endpoint https://example.com/hook --http-method POST
ev list-api-destinations

step "Clean up: DeleteRule with targets, DeleteEventBus with rules, then in order"
ev delete-rule --name orders --event-bus-name "$bus"
check "AWS: ValidationException, the rule still has targets"
ev delete-event-bus --name "$bus"
check "does the emulator refuse a bus that still has rules? (the console says so; AWS?)"
ev remove-targets --rule orders --event-bus-name "$bus" --ids plain path xform
ev delete-rule --name orders --event-bus-name "$bus"
ev delete-archive --archive-name probe-archive
ev list-rules --event-bus-name "$bus" --query 'Rules[].Name'
check "the archive's managed rule went with the archive"
ev delete-event-bus --name "$bus"
ev delete-event-bus --name probe-bus-2
ev delete-event-bus --name default
check "AWS: the default bus can't be deleted"
ev list-event-buses --query 'EventBuses[].Name'
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** ListEventBuses, CreateEventBus, DeleteEventBus (Buses); ListRules, PutRule,
  DescribeRule, EnableRule, DisableRule, DeleteRule, ListTargetsByRule, PutTargets,
  RemoveTargets, PutEvents (a bus's page).
- **Common:** TestEventPattern (where an event went; a rule's pattern test), DescribeEventBus and
  UpdateEventBus (the bus's description), ListArchives, CreateArchive, StartReplay,
  DescribeReplay (archives on a bus's page).
- **Left out:** watching a bus through a catch-all rule and queue the console would make (it
  would create things on the person's instance, a design decision and maybe a new term: ask
  Andrew), connections and API destinations, partner sources, endpoints (rare locally).

### Workflows

- Put an event and see where it went: after PutEvents, each rule on the bus with whether its
  pattern matched (TestEventPattern with the event as sent), and its targets linked to their
  consoles; send the last event again; start from a template (a custom event, a Scheduled
  Event, an S3 Object Created event).
- Test a rule's pattern: the pattern formatted, a sample event, match or no match.
- Read a rule whole: its pattern or schedule, state, targets with their input (path,
  transformer, constant), retry policy and dead-letter queue; edit the pattern in place.
- Add a target: a queue, a topic, a Lambda function or a log group picked from the instance.
- Archive and replay: an archive's state and event count on its bus; create one; replay a time
  window, polling while STARTING or RUNNING.
- The bus's description, editable.

### Layouts

A. **Keep Buses and a bus's page, extended (recommended).** `/eventbridge` and
   `/eventbridge/$bus`. The bus's page keeps its rules table; each rule opens a panel with its
   pattern, test and targets; Put events shows where it went; an Archives section below.

```
EventBridge / default                              [Put events] [Create rule]
Rules
  orders   ENABLED  {"source":["probe.app"]}   2 targets   ▸
    Pattern (formatted) [Edit]   Test: {sample event} → matches
    Targets: orders-queue (input path $.detail) · retry 2 · DLQ orders-dlq
Archives: probe-archive ENABLED 2 events [Replay]
Put events → 1 sent: orders ✓ (orders-queue), audit ✗
```

B. **A rule page** (`/eventbridge/$bus/rules/$rule`) as AWS. More routes; the rule's targets are
   few enough for a panel.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). Watching a bus (idea 1) is left out:
the console would have to create a rule and a queue of its own on the instance, which no console
does yet; ask Andrew first. No new term; `@aws-sdk/client-eventbridge` was already a dev
dependency.

## Build

Built 2026-12-19, layout A.

- `features/eventbridge/events.ts`: the event as a rule sees it (the envelope TestEventPattern
  needs), templates (a custom order, an S3 Object Created, a Scheduled Event), a target's input
  and delivery in words, an archive's ARN from its bus's.
- `api/eventbridge`: TestEventPattern; targets with their input, transformer, retry policy,
  dead-letter queue and message group; archives (list, create, delete), StartReplay and
  DescribeReplay (polled while STARTING or RUNNING); PutRule keeps a rule's state when its
  pattern changes. (An UpdateEventBus call for the description was added here, unused, and
  later removed.)
- `put-events-dialog.tsx`: the form is kept to put again, and "Where it went" lists each rule
  with a pattern: matched and sent to its targets, didn't match, matched but disabled or without
  targets. The aws.* templates aren't offered there: PutEvents refuses aws.* sources.
- `rule-pattern.tsx` in an opened rule: the pattern formatted, Edit in place, and a test event
  (from a template, envelope included) checked with Test pattern. Targets show what they send
  and their delivery. `archives.tsx`: a bus's archives with their event count, Create archive,
  replay the last hour or day. `add-target-dialog.tsx`: a Lambda function picker.
- Tests: `test/eventbridge-events.test.ts`, `eventbridge-map.test.ts`. Smoke: test the rule's
  pattern, put an event, see it matched and sent to the queue.

Left for the next iteration:

- Watching a bus (ask first: the console would create a rule and a queue of its own).
- Editing the bus's description and settings; a log group picker for targets; the rules that
  target a queue, topic or function on their consoles.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
