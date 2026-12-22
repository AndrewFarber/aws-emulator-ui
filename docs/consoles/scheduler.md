# EventBridge Scheduler console (`scheduler`)

Status: done (iteration 1)
Release: 1.0.1296 · Category: Application Integration · Custom console: Schedules
(`/scheduler/schedules`), a schedule's page (`/scheduler/schedules/$group/$schedule`) and
Schedule groups (`/scheduler/groups`)

## Research

### Model

12 operations, all implemented (REST JSON, API 2021-06-30). Two model resources: Schedule
(by name, in a group) and ScheduleGroup (by name).

- Schedule: `CreateSchedule`, `GetSchedule`, `ListSchedules` (by group, state, name prefix),
  `UpdateSchedule` (the whole schedule is replaced), `DeleteSchedule`. A schedule has an
  expression (`rate()`, `cron()`, `at()`), a time zone, a flexible time window, start and end
  dates, a state, an action after completion, and one target (an ARN, a role, an input, a retry
  policy, a dead-letter queue, and per-service parameters).
- ScheduleGroup: `CreateScheduleGroup`, `GetScheduleGroup`, `ListScheduleGroups`,
  `DeleteScheduleGroup` (its schedules go with it); `default` always exists.
- Tags on groups.

There is no call for a schedule's next run times: AWS's console computes its preview of the
next 10 itself, and so must this one.

Resource types: `AWS::Scheduler::Schedule` and `AWS::Scheduler::ScheduleGroup`, both created.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-19):
GitHub code search counts (`"<Op>Command" "client-scheduler" language:TypeScript`) and what the
CDK's constructs create.

| Operation | Hits |
| --- | --- |
| CreateSchedule | 552 |
| DeleteSchedule | 390 |
| UpdateSchedule | 236 |
| GetSchedule | 218 |
| ListSchedules | 126 |
| CreateScheduleGroup | 54 |
| ListScheduleGroups | 26 |
| DeleteScheduleGroup | 25 |
| TagResource | 24 |

Code creates and deletes schedules far more than it reads groups: apps make one-time schedules
and remove them.

- **The CDK**
  ([aws_scheduler](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_scheduler-readme.html),
  [targets](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_scheduler_targets-readme.html)):
  `Schedule` with `ScheduleExpression.rate`, `.cron({…, timeZone})` or `.at(date, zone)`,
  `enabled`, `start`, `end`, `timeWindow`; templated targets (`LambdaInvoke`, `SqsSendMessage`,
  `SnsPublish`, `StepFunctionsStartExecution`, `EventBridgePutEvents`, `KinesisStreamPutRecord`,
  `FirehosePutRecord`, `EcsRunFargateTask`, …) and `Universal`; each makes an execution role
  Scheduler may assume; dead-letter queue, retries, maximum event age. `ActionAfterCompletion`
  isn't in CloudFormation, so a stack can't make a schedule that deletes itself. No custom
  resource.

Tiers:

- **Core:** ListSchedules, GetSchedule, CreateSchedule, UpdateSchedule (state), DeleteSchedule
- **Common:** groups, next run times (computed), a run now (a direct call of the target), tags
- **Rare here:** KMS keys, flexible windows in a local test

### Use cases

Most frequent first, for a person running the emulator locally:

1. See a stack's schedules: when each runs next, and what it calls with what input.
2. Run one now instead of waiting for it.
3. Pause and resume a schedule.
4. Make a schedule to try something: every minute, or once a minute from now, into a queue or a
   function.
5. Check an expression: what it means in words and when it fires, in its time zone.
6. Clean up: delete schedules, or a group with its schedules.

### How AWS presents it

Research agent, 2026-12-19
([schedule types](https://docs.aws.amazon.com/scheduler/latest/UserGuide/schedule-types.html),
[getting started](https://docs.aws.amazon.com/scheduler/latest/UserGuide/getting-started.html),
[troubleshooting](https://docs.aws.amazon.com/scheduler/latest/UserGuide/troubleshooting.html),
[targets](https://docs.aws.amazon.com/scheduler/latest/UserGuide/managing-targets.html)):

- A create wizard: name, description, group; one-time (date, time, time zone) or recurring
  (cron, or rate as a value and unit), flexible time window, timeframe (time zone, start, end);
  then a templated or universal target with its input; then state, action after completion,
  retries, dead-letter queue, encryption, role; then review. It previews the next 10 trigger
  times.
- Schedules list with Status; groups.
- Expression rules: `cron(minutes hours day-of-month month day-of-week year)` with day-of-week
  1 for Sunday, one of the two day fields `?`, `L`, `W` and `#`; `rate(n minute|hour|day)`;
  `at(yyyy-mm-ddThh:mm:ss)` in the schedule's time zone; IANA time zones, a skipped hour skipped,
  a repeated hour run once; a flexible window moves each run up to so many minutes later.

### How others present it

- **Google Cloud Scheduler:** the last run's status, and Force run.
- **Kubernetes CronJobs** in k9s and Lens: trigger and suspend.
- **crontab.guru:** an expression in words and its next times.
- **GitHub Actions** and **Azure Logic Apps** recurrence: time zones, start times.
- Worth taking: the next runs in the schedule's zone and here, the expression in words, a warning
  when a cron looks like crontab (five fields, day 0), Run now as a direct call clearly labelled,
  enable and disable in place, links to the target's console.

### Probe

Run 2026-12-19 on 1.0.1296 (the scripts below, about 4 minutes). Results:

- **Schedules fire, on time.** Into an SQS queue: `rate(1 minute)` fired at creation, then every
  60 seconds after it; `cron(* * * * ? *)` in Europe/Berlin fired at second 0 of each minute;
  `at()` fired at its second; a DISABLED schedule never fired. Each delivered its `Input` as
  given.
- **`ActionAfterCompletion: DELETE`** deleted the one-time schedule after it fired.
- **A universal target** (`aws-sdk:sqs:sendMessage`) fired too.
- **Roles:** a role that doesn't trust `scheduler.amazonaws.com` is refused at creation ("The
  execution role you provide must allow AWS EventBridge Scheduler to assume the role"); a role
  that trusts it but may do nothing is accepted, and its schedule silently delivers nothing.
- **Validation as AWS:** a malformed rate, a five-field cron with both day fields set, and a
  flexible window without its size are refused.
- Groups: `default` exists; ListSchedules filters by group, state and name prefix;
  UpdateSchedule replaces the schedule (state included); tags on a group; DeleteScheduleGroup
  deletes its schedules.

The probe scripts, to run again on a new release (they need `jq`):

```sh
#!/usr/bin/env bash
# Probes EventBridge Scheduler on a throwaway emulator: schedules and groups,
# expressions, and whether schedules fire into SQS on time. Takes about 3
# minutes. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-scheduler.sh
set -uo pipefail
sch() { aws scheduler "$@" --output json 2>&1; }
step() { printf '\n== %s (%s)\n' "$*" "$(date -u +%H:%M:%S)"; }
q="$(aws sqs create-queue --queue-name probe-fired --query QueueUrl --output text)"
qarn="$(aws sqs get-queue-attributes --queue-url "$q" --attribute-names QueueArn --query Attributes.QueueArn --output text)"
role="$(aws iam create-role --role-name probe-scheduler --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"scheduler.amazonaws.com"},"Action":"sts:AssumeRole"}]}' --query Role.Arn --output text)"
aws iam put-role-policy --role-name probe-scheduler --policy-name send --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"*","Resource":"*"}]}'
bare="$(aws iam create-role --role-name probe-bare --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' --query Role.Arn --output text)"
# A target as JSON: the CLI's shorthand can't carry JSON in Input.
target() { jq -nc --arg arn "$qarn" --arg role "${2:-$role}" --arg input "$1" '{Arn: $arn, RoleArn: $role, Input: $input}'; }

step "Groups: default exists; CreateScheduleGroup"
sch list-schedule-groups | jq -c '[.ScheduleGroups[] | {Name, State}]'
sch create-schedule-group --name probe-group | jq -c .

step "CreateSchedule: rate(1 minute), a cron every minute in a time zone, a one-time at() 70 s ahead, a disabled one"
sch create-schedule --name every-minute --schedule-expression 'rate(1 minute)' --flexible-time-window Mode=OFF --target "$(target '{"kind":"rate"}')" | jq -c .
sch create-schedule --name cron-minute --group-name probe-group --schedule-expression 'cron(* * * * ? *)' --schedule-expression-timezone Europe/Berlin --flexible-time-window Mode=OFF --target "$(target '{"kind":"cron"}')" | jq -c .
at="$(date -u -d '+70 seconds' +%Y-%m-%dT%H:%M:%S)"
sch create-schedule --name once --schedule-expression "at($at)" --flexible-time-window Mode=OFF --action-after-completion DELETE --target "$(target '{"kind":"once"}')" | jq -c .
sch create-schedule --name paused --state DISABLED --schedule-expression 'rate(1 minute)' --flexible-time-window Mode=OFF --target "$(target '{"kind":"paused"}')" | jq -c .
sch create-schedule --name wrong-role --schedule-expression 'rate(1 minute)' --flexible-time-window Mode=OFF --target "$(target '{"kind":"wrong-role"}' "$bare")" | jq -c .
step "Validation: a bad expression, a flexible window without its size"
sch create-schedule --name bad --schedule-expression 'rate(1 minutes)x' --flexible-time-window Mode=OFF --target "$(target '{}')" | head -2
sch create-schedule --name bad2 --schedule-expression 'cron(0 12 * * * *)' --flexible-time-window Mode=OFF --target "$(target '{}')" | head -2
sch create-schedule --name bad3 --schedule-expression 'rate(5 minutes)' --flexible-time-window Mode=FLEXIBLE --target "$(target '{}')" | head -2

step "GetSchedule, ListSchedules (by group, by state, name prefix)"
sch get-schedule --name once | jq -c '{Name, State, ScheduleExpression, ActionAfterCompletion, CreationDate, Target: (.Target | {Arn, Input, RetryPolicy})}'
sch list-schedules | jq -c '[.Schedules[] | {Name, GroupName, State, Target: .Target.Arn}]'
sch list-schedules --group-name probe-group | jq -c '[.Schedules[].Name]'
sch list-schedules --state DISABLED | jq -c '[.Schedules[].Name]'
sch list-schedules --name-prefix every | jq -c '[.Schedules[].Name]'

step "Wait 150 s, then read what reached the queue"
sleep 150
for _ in 1 2 3 4 5; do
  aws sqs receive-message --queue-url "$q" --max-number-of-messages 10 --attribute-names All --output json | jq -c '.Messages[]? | {body: .Body, sent: (.Attributes.SentTimestamp | tonumber / 1000 | todate)}'
done
step "The one-time schedule after it fired (ActionAfterCompletion DELETE)"
sch get-schedule --name once | head -3

step "UpdateSchedule: disable every-minute (the whole schedule is replaced); tags"
sch update-schedule --name every-minute --state DISABLED --schedule-expression 'rate(1 minute)' --flexible-time-window Mode=OFF --target "$(target '{"kind":"rate"}')" | jq -c .
sch get-schedule --name every-minute | jq -c '{State}'
garn="$(aws scheduler get-schedule-group --name probe-group --query Arn --output text)"
sch tag-resource --resource-arn "$garn" --tags Key=env,Value=probe | jq -c .
sch list-tags-for-resource --resource-arn "$garn" | jq -c .
step "Lambda target, universal target (sqs:sendMessage through the SDK)"
sch create-schedule --name universal --schedule-expression 'rate(1 minute)' --flexible-time-window Mode=OFF \
  --target "$(jq -nc --arg role "$role" --arg q "$q" '{Arn: "arn:aws:scheduler:::aws-sdk:sqs:sendMessage", RoleArn: $role, Input: ({QueueUrl: $q, MessageBody: "from universal"} | tojson)}')" | jq -c .
step "DeleteScheduleGroup deletes its schedules"
sch delete-schedule-group --name probe-group | jq -c .
sleep 2
sch get-schedule --name cron-minute --group-name probe-group | head -2
```

Roles, and a universal target:

```sh
#!/usr/bin/env bash
# Scheduler follow-up: a role Scheduler can't assume, and a universal target
# firing. Takes about 75 s. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-scheduler-2.sh
set -uo pipefail
q="$(aws sqs create-queue --queue-name probe-fired --query QueueUrl --output text)"
qarn="$(aws sqs get-queue-attributes --queue-url "$q" --attribute-names QueueArn --query Attributes.QueueArn --output text)"
role="$(aws iam create-role --role-name ok --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"scheduler.amazonaws.com"},"Action":"sts:AssumeRole"}]}' --query Role.Arn --output text)"
aws iam put-role-policy --role-name ok --policy-name all --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"*","Resource":"*"}]}'
bare="$(aws iam create-role --role-name bare --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' --query Role.Arn --output text)"
nopol="$(aws iam create-role --role-name nopol --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"scheduler.amazonaws.com"},"Action":"sts:AssumeRole"}]}' --query Role.Arn --output text)"
echo "== a role that doesn't trust Scheduler, at create"
aws scheduler create-schedule --name wrong-role --schedule-expression 'rate(1 minute)' --flexible-time-window Mode=OFF \
  --target "$(jq -nc --arg a "$qarn" --arg r "$bare" '{Arn: $a, RoleArn: $r, Input: "wrong-role"}')" 2>&1 | head -2
echo "== a role that trusts Scheduler but may do nothing"
aws scheduler create-schedule --name no-policy --schedule-expression 'rate(1 minute)' --flexible-time-window Mode=OFF \
  --target "$(jq -nc --arg a "$qarn" --arg r "$nopol" '{Arn: $a, RoleArn: $r, Input: "no-policy"}')" --output json 2>&1 | head -2
echo "== universal target"
aws scheduler create-schedule --name universal --schedule-expression 'rate(1 minute)' --flexible-time-window Mode=OFF \
  --target "$(jq -nc --arg r "$role" --arg q "$q" '{Arn: "arn:aws:scheduler:::aws-sdk:sqs:sendMessage", RoleArn: $r, Input: ({QueueUrl: $q, MessageBody: "from universal"} | tojson)}')" --output json | jq -c .
sleep 70
for _ in 1 2 3; do aws sqs receive-message --queue-url "$q" --max-number-of-messages 10 --output json | jq -c '[.Messages[]?.Body]'; done
```

## Plan

### Operations

- **Core:** ListSchedules (every page) and ListScheduleGroups (Schedules, Groups), GetSchedule (a
  schedule's page; the list reads each for its expression), CreateSchedule, UpdateSchedule
  (enable or disable, Edit), DeleteSchedule.
- **Common:** CreateScheduleGroup, DeleteScheduleGroup; IAM ListRoles, CreateRole, PutRolePolicy
  (the role picker, "Create a role for Scheduler"); Run now as the target's own call: SQS
  SendMessage, SNS Publish, Lambda Invoke, Step Functions StartExecution, EventBridge PutEvents;
  the target pickers' lists (queues, functions, topics, state machines).
- **Left out:** KMS keys, tags, universal targets' Run now (it would need the generic, untyped
  call), ECS, Kinesis, Firehose, CodeBuild and SageMaker targets' parameters (shown as JSON).

### Workflows

- What runs when: Schedules lists each schedule's group, state, expression, next run and
  target; filter by group or name.
- A schedule: its expression in words, the next 10 runs in its time zone and here, its target
  (a link to the queue, function, topic or state machine), input, retry policy, dead-letter
  queue, role.
- Run now: the target's own call with the schedule's input (labelled as a direct call, not a
  Scheduler invocation).
- Pause: a switch per schedule (UpdateSchedule with the same schedule, the state changed); a
  past one-time schedule warns that enabling it fires it at once.
- Make one: Create schedule: name, group, recurring or one-time, the expression (with its
  meaning and next runs as typed), time zone, target type and resource, input, role, delete
  after completion; Edit reuses it.
- Groups: each with its schedules' count; create; delete with its schedules, confirmed.

### Layouts

A. **Schedules, a schedule's page, and Groups (recommended).** Like SQS and Step Functions.

   ```
   Scheduler > Schedules
   [Group: all ▾] [Filter by name]                               [Create schedule]
   Name           Group    Expression           Next run          Target          On
   every-minute   default  rate(1 minute)       in 42 s           queue jobs      (•)
   nightly        app      cron(0 2 * * ? *)    tomorrow 02:00    fn cleanup      (•)
   ```

B. **Schedules grouped under their groups on one page.** Fewer routes; groups are rarely more
   than a label.

C. **A calendar of the coming runs.** Good for many schedules; a list answers the usual question
   ("when next?") faster.

Size of A: 3 plain `.ts` files (expressions, map, targets) with tests, 6 pages and dialogs, the
client and hooks.

### Decision

Layout A, Claude's call (delegated, 2026-12-19). No new term or rule.
`@aws-sdk/client-scheduler` was approved by Andrew on 2026-12-19, pinned to 3.1184.0.

## Build

Built 2026-12-19, layout A.

- `src/engine`: `@aws-sdk/client-scheduler` 3.1184.0 as a dev dependency (types only), the
  `Scheduler` namespace in `src/sdk.ts`.
- `api/scheduler/expressions.ts`: rate, cron (six fields, `? L W #`, names, steps, ranges) and
  at() read or refused with the reason (a five-field crontab line called out), their next runs
  in a time zone without a date library (a wall time to an instant through `Intl`, a skipped
  hour skipped, a repeated one run at its second time; a rate counted from its creation or
  start; start and end dates), and in words. `targets.ts`: a target's kind and name from its
  ARN. `map.ts`: a schedule, the input UpdateSchedule takes to change only the state (it
  replaces the whole schedule), times for people. `client.ts`, `queries.ts`: the calls, Run now
  (the target's own SendMessage, Invoke, Publish, StartExecution or PutEvents with the input),
  the target picker's candidates from the SQS, Lambda, SNS, Step Functions and EventBridge
  clients, and the role made for Scheduler.
- `features/scheduler/`: `schedules-page.tsx` (next run, target, enabled in place),
  `schedule-page.tsx` (next 10 runs in its zone and here, the target with a link to its console,
  Run now, Edit, Delete), `schedule-form-dialog.tsx` (presets, the expression read as typed,
  time zones, target picker, roles that trust `scheduler.amazonaws.com`, Create a role for
  Scheduler), `groups-page.tsx`, `next-run.ts`. Routes in `router.tsx`, the entry in
  `service-views.ts` (Application Integration, `CalendarClockIcon`). The role picker uses the
  Step Functions console's trust check, now `trustsService` for any principal.
- Tests: `test/scheduler-expressions.test.ts` (time zones, a DST change both ways, the day
  rules, refusals, words), `scheduler-map.test.ts`. Smoke: a schedule into a new queue made
  from the form (preset, target, a role made for it); ten next runs; the queue receives its
  message; Run now; disabled.

Left for the next iteration: flexible windows and start and end dates in the form; dead-letter
queues and retries; universal targets' Run now (it would need the generic, untyped call);
tags.

## Iterations

None yet.
