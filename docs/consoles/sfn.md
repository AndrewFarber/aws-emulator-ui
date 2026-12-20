# Step Functions console (`sfn`)

Status: done (iteration 1)
Release: 1.0.1296 · Category: Application Integration · Custom console: State machines
(`/stepfunctions/state-machines`), a state machine's page (`…/$machine`: Executions, Definition,
Tags) and an execution's page (`…/$machine/executions/$execution`: Steps, Input and output,
Events)

## Research

### Model

37 operations, all 37 implemented (JSON 1.0, API 2016-11-23). The model binds no model
resources; state machines, executions and activities are addressed by ARN. An execution's ARN
is its state machine's with `execution` for `stateMachine`, then `:<name>`.

The nouns that matter for a console:

- StateMachine: `CreateStateMachine`, `DescribeStateMachine`, `ListStateMachines` (paged),
  `UpdateStateMachine`, `DeleteStateMachine`; `ValidateStateMachineDefinition`
- Execution: `StartExecution`, `StartSyncExecution` (Express only; a `sync-` host prefix the
  engine skips), `DescribeExecution`, `ListExecutions` (paged, by status), `StopExecution`,
  `RedriveExecution`; `GetExecutionHistory` (paged, up to 1,000 a page)
- Task callbacks: `SendTaskSuccess`, `SendTaskFailure`, `SendTaskHeartbeat`
- State: `TestState` (one state in isolation, with an inspection level and mocks)
- Activity, ActivityTask: `CreateActivity`, `GetActivityTask` (a worker's long poll)…
- Versions and aliases, Map Runs, tags

Resource types: `AWS::StepFunctions::StateMachine`, `Activity`, `StateMachineVersion` and
`StateMachineAlias`, all created.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-19):
GitHub code search counts (`"<Op>Command" language:TypeScript`), AWS's SDK code examples, and
what the CDK's constructs create.

| Operation | Hits | Operation | Hits |
| --- | --- | --- | --- |
| StartExecution | 1,160 | CreateStateMachine | 135 |
| DescribeExecution | 467 | DeleteStateMachine | 97 |
| SendTaskSuccess | 294 | UpdateStateMachine | 96 |
| ListExecutions | 285 | StartSyncExecution | 80 |
| CreateActivity | 229 (other SDKs' too) | SendTaskHeartbeat | 61 |
| DescribeStateMachine | 180 | GetActivityTask | 59 |
| GetExecutionHistory | 178 | TestState | 41 |
| StopExecution | 155 | RedriveExecution | 32 |
| SendTaskFailure | 147 | | |
| ListStateMachines | 141 | | |

- **AWS's SDK examples**
  ([code library](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_sfn_code_examples.html)):
  one JavaScript action, StartExecution with only the state machine's ARN.
- **The CDK**
  ([aws_stepfunctions](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_stepfunctions-readme.html),
  [tasks](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_stepfunctions_tasks-readme.html)):
  `StateMachine` (STANDARD or EXPRESS, JSONPath or JSONata) with a role it creates and grants
  each task; logging to a log group, X-Ray tracing, encryption. Tasks: `LambdaInvoke` (result
  under `$.Payload`, retried on Lambda's transient errors by default), `SqsSendMessage`,
  `SnsPublish`, `EventBridgePutEvents`, `DynamoGetItem` and friends, `CallAwsService`,
  `StepFunctionsStartExecution`, `HttpInvoke`. Patterns: request-response, `.sync` and
  `.waitForTaskToken`. No custom resource, though `EvaluateExpression` and
  `CallAwsServiceCrossRegion` add Lambda functions.

Tiers:

- **Core:** StartExecution, DescribeExecution, ListExecutions, GetExecutionHistory,
  ListStateMachines, DescribeStateMachine
- **Common:** SendTaskSuccess and SendTaskFailure, StopExecution, CreateStateMachine and
  UpdateStateMachine with ValidateStateMachineDefinition, DeleteStateMachine,
  StartSyncExecution, RedriveExecution, tags
- **Rare or production-only:** activities (workers poll them), versions and aliases (deployment
  routing), Map Runs (distributed Map), TestState (Workflow Studio's), SendTaskHeartbeat

### Use cases

Most frequent first, for a person running the emulator locally:

1. Start an execution of a deployed state machine with a test input, and watch it run.
2. See why an execution failed: which state, its error and cause, its input.
3. Answer a task waiting on a callback (`.waitForTaskToken`), as the human or system would.
4. Run it again with the same input after a fix, or redrive it from where it failed.
5. Read what each state received and returned.
6. Stop a stuck execution.
7. Read or edit the definition, checked as it's typed.
8. Try a definition quickly: create a state machine with a role Step Functions may assume.

### How AWS presents it

From the developer guide's execution-details pages (research agent, 2026-12-19:
[execution details](https://docs.aws.amazon.com/step-functions/latest/dg/concepts-view-execution-details.html),
[debugging in the console](https://docs.aws.amazon.com/step-functions/latest/dg/debug-sm-exec-using-ui.html),
[TestState](https://docs.aws.amazon.com/step-functions/latest/dg/test-state-isolation.html)):

- **An execution's page:** Stop (while running), Start new execution, Redrive, Export. Details,
  Execution input and output side by side, Definition. A failure's banner gives the cause and
  "View step details".
- **Graph view** with status colours; **Table view** (Name, Type, Status, Resource, Started
  After, an optional Timeline; Map and Parallel as a tree); a step's panel with Input, Output,
  an advanced view of each path's effect, Details, Definition, Retries and Events.
- **Events table:** 25 a page, filters by type, each event expandable.
- **Express:** no history but CloudWatch Logs Insights, with logging on.
- **A state machine's page:** Executions and Versions (confirmed); Monitoring, Logging,
  Definition, Aliases, Tags (unverified).

### How others present it

- **Temporal Web UI** ([docs](https://docs.temporal.io/web-ui)): timeline, compact and full
  history; a Pending Activities panel; "Start Workflow Like This One". Worth taking: what's
  waiting (for Step Functions, the task tokens to answer), and starting again with this input.
- **Azure Logic Apps** run history
  ([docs](https://learn.microsoft.com/en-us/azure/logic-apps/view-workflow-status-run-history)):
  each action's inputs and outputs, "succeeded with retries", Resubmit with the same inputs.
  Worth taking: attempts per step, start again.
- **Google Cloud Workflows** ([steps](https://docs.cloud.google.com/workflows/docs/debug-steps)):
  a Steps tab with each step's state and exception, filterable.
- **Conductor** and **Durable Functions Monitor**: the path taken in colour, each retry's
  attempt, a Gantt chart.
- **AWS Toolkit for VS Code** and **LocalStack**: definition checks (a `Next` to no state), start
  with input; LocalStack mocks integrations and lacks RedriveExecution.

### Probe

Run 2026-12-19 on 1.0.1296 (the scripts below). Results:

- **State machines** are created, described (`loggingConfiguration` OFF, tracing off by
  default), listed, updated (a new `revisionId`; `--publish` makes version 1), aliased, tagged
  and deleted (gone at once). ValidateStateMachineDefinition finds a `Next` to no state and a
  missing end, with locations.
- **A role that doesn't exist is accepted** at CreateStateMachine, and **the execution role is
  enforced**: a Task fails with `States.TaskFailed`, "The principal states.amazonaws.com is not
  authorized to assume the provided role", unless the role exists and trusts
  `states.amazonaws.com`; and with a role without a policy, the task fails with the service's
  AccessDenied. Pass, Choice, Wait, Parallel and Map need no role.
- **Executions run for real:** Pass (Parameters, ResultPath, intrinsic functions), Choice,
  Wait (1 s), Parallel, Map (inline, 40 items), Succeed and Fail; JSONata. A missing JSONPath
  fails with `States.Runtime` and a cause naming the state, as AWS does. Names are unique
  (`ExecutionAlreadyExists`).
- **Integrations call the emulator's services:** `sqs:sendMessage` sent the message,
  `dynamodb:putItem` wrote the item, a `dynamodb:getItem` on a missing table failed with
  `DynamoDB.ResourceNotFoundException`, was retried, then caught. (In one earlier run a Catch
  after two other tasks didn't fire; it didn't happen again.) Lambda wasn't tried: `zip` isn't in
  the dev shell.
- **Callbacks:** `sqs:sendMessage.waitForTaskToken` stays RUNNING after `TaskSubmitted`; the token
  is in `TaskScheduled`'s parameters as resolved; SendTaskSuccess ends it with that output;
  the token used again is `TaskTimedOut`, a made-up one `InvalidToken`. Activities:
  GetActivityTask hands out the input and a token; SendTaskFailure fails the execution with
  that error and cause.
- **StopExecution** ends it ABORTED with the error and cause given. **RedriveExecution** answers
  with a `redriveDate` and counts it (`redriveCount` 1), but the execution stays FAILED: a Fail
  state fails again, so this needs a retriable failure to show more.
- **History:** every event type AWS documents, with state names, inputs, outputs, task
  parameters and errors; paged at 100 (1,000 with `maxResults`). **`previousEventId` is always
  the previous ID**, where AWS links each event to its cause, so a console can't pair events by
  it: task events carry `resourceType` and `resource`, which match the definition.
- **Express:** StartExecution returns an `…:express:…` ARN that DescribeExecution refuses, and
  ListExecutions answers `StateMachineTypeNotSupported`, as AWS does. **StartSyncExecution and
  TestState answer when sent to the instance's own host** (as the engine sends them; the CLI's
  `sync-` prefix doesn't resolve): a sync run returns status, output, or error and cause;
  TestState at DEBUG returns each path's effect and `nextState`.
- Timestamps have millisecond resolution.

The probe scripts, to run again on a new release (they need `jq`):

```sh
#!/usr/bin/env bash
# Probes Step Functions on a throwaway emulator: the core and common operations
# in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-sfn.sh
set -uo pipefail

sfn() { aws stepfunctions "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
role=arn:aws:iam::000000000000:role/probe-sfn
acct=000000000000
# Waits for an execution to leave RUNNING, at most 30 s; prints its status.
wait_exec() {
  local s=""
  for _ in $(seq 1 60); do
    s="$(aws stepfunctions describe-execution --execution-arn "$1" --query status --output text 2>&1)"
    [ "$s" != RUNNING ] && { echo "status: $s"; return 0; }
    sleep 0.5
  done
  echo "status: still $s after 30 s"
}

step "ValidateStateMachineDefinition: a good one, a bad Next"
sfn validate-state-machine-definition --definition '{"StartAt":"A","States":{"A":{"Type":"Pass","End":true}}}' | jq -c .
sfn validate-state-machine-definition --definition '{"StartAt":"A","States":{"A":{"Type":"Pass","Next":"Nope"}}}' | jq -c .

step "CreateStateMachine STANDARD: Pass, Choice, Wait, Parallel, Map, Fail with Catch"
def='{
 "Comment": "probe",
 "StartAt": "Prepare",
 "States": {
  "Prepare": {"Type": "Pass", "Parameters": {"order.$": "$.order", "items": [1, 2, 3]}, "ResultPath": "$.prepared", "Next": "Big?"},
  "Big?": {"Type": "Choice", "Choices": [{"Variable": "$.order.total", "NumericGreaterThan": 100, "Next": "Review"}], "Default": "Fan out"},
  "Review": {"Type": "Wait", "Seconds": 1, "Next": "Fan out"},
  "Fan out": {"Type": "Parallel", "Branches": [
     {"StartAt": "B1", "States": {"B1": {"Type": "Pass", "Result": "one", "End": true}}},
     {"StartAt": "B2", "States": {"B2": {"Type": "Pass", "Result": "two", "End": true}}}],
   "ResultPath": "$.branches", "Next": "Each item"},
  "Each item": {"Type": "Map", "ItemsPath": "$.prepared.items", "ItemProcessor": {"ProcessorConfig": {"Mode": "INLINE"}, "StartAt": "Double", "States": {"Double": {"Type": "Pass", "End": true}}}, "ResultPath": "$.mapped", "Next": "Maybe fail"},
  "Maybe fail": {"Type": "Choice", "Choices": [{"Variable": "$.order.fail", "BooleanEquals": true, "Next": "Boom"}], "Default": "Done"},
  "Boom": {"Type": "Fail", "Error": "OrderFailed", "Cause": "asked to fail"},
  "Done": {"Type": "Succeed"}
 }}'
sm="$(aws stepfunctions create-state-machine --name probe-flow --definition "$def" --role-arn "$role" --type STANDARD --tags key=env,value=probe --query stateMachineArn --output text 2>&1)"
echo "arn: $sm"
sfn describe-state-machine --state-machine-arn "$sm" | jq '{status, type, roleArn, creationDate, loggingConfiguration, tracingConfiguration, revisionId, def: (.definition | length)}'

step "ListStateMachines"
sfn list-state-machines | jq -c '[.stateMachines[] | {name, type}]'

step "StartExecution (named, with input), then DescribeExecution while running and done"
ex="$(aws stepfunctions start-execution --state-machine-arn "$sm" --name run-1 --input '{"order":{"id":"o1","total":150}}' --query executionArn --output text 2>&1)"
echo "execution: $ex"
sfn describe-execution --execution-arn "$ex" | jq -c '{status, startDate, stopDate}'
wait_exec "$ex"
sfn describe-execution --execution-arn "$ex" | jq '{status, startDate, stopDate, input, output, stateMachineArn, name}'
check "AWS: SUCCEEDED; output has prepared, branches [one, two], mapped (3 copies)"

step "GetExecutionHistory: event types and order; one TaskStateEntered's details; paging"
sfn get-execution-history --execution-arn "$ex" | jq -c '[.events[] | .type]'
sfn get-execution-history --execution-arn "$ex" | jq -c '.events[] | select(.type == "PassStateExited") | .stateExitedEventDetails' | head -2
sfn get-execution-history --execution-arn "$ex" | jq -c '.events[0] | keys'
sfn get-execution-history --execution-arn "$ex" --max-items 3 | jq -c '{n: (.events | length), NextToken: (.NextToken != null)}'
sfn get-execution-history --execution-arn "$ex" --reverse-order --max-items 1 | jq -c '.events[0].type'
sfn get-execution-history --execution-arn "$ex" --include-execution-data | jq -c '[.events[] | select(.type=="ExecutionSucceeded")][0].executionSucceededEventDetails | keys'

step "A failing run: Fail state, error and cause"
ex2="$(aws stepfunctions start-execution --state-machine-arn "$sm" --input '{"order":{"id":"o2","total":5,"fail":true}}' --query executionArn --output text)"
wait_exec "$ex2"
sfn describe-execution --execution-arn "$ex2" | jq -c '{status, error, cause, redriveStatus, redriveStatusReason}'
sfn get-execution-history --execution-arn "$ex2" --reverse-order --max-items 2 | jq -c '[.events[] | {type, d: (.executionFailedEventDetails // .failStateEnteredEventDetails // null)}]'

step "Bad input: a Choice on a missing path"
ex3="$(aws stepfunctions start-execution --state-machine-arn "$sm" --input '{}' --query executionArn --output text)"
wait_exec "$ex3"
sfn describe-execution --execution-arn "$ex3" | jq -c '{status, error, cause}'

step "Same name again: ExecutionAlreadyExists (AWS, with different input)"
sfn start-execution --state-machine-arn "$sm" --name run-1 --input '{"x":1}' | head -2

step "ListExecutions: all, by status, paging"
sfn list-executions --state-machine-arn "$sm" | jq -c '[.executions[] | {name, status}]'
sfn list-executions --state-machine-arn "$sm" --status-filter FAILED | jq -c '[.executions[].name]'
sfn list-executions --state-machine-arn "$sm" --max-items 1 | jq -c '{n: (.executions | length), more: (.NextToken != null)}'

step "Wait 30 s, then StopExecution while running"
long="$(aws stepfunctions create-state-machine --name probe-wait --definition '{"StartAt":"W","States":{"W":{"Type":"Wait","Seconds":30,"End":true}}}' --role-arn "$role" --query stateMachineArn --output text)"
ex4="$(aws stepfunctions start-execution --state-machine-arn "$long" --query executionArn --output text)"
sleep 1
sfn describe-execution --execution-arn "$ex4" | jq -c '{status}'
sfn stop-execution --execution-arn "$ex4" --error Probe --cause "stopped by the probe" | jq -c .
sfn describe-execution --execution-arn "$ex4" | jq -c '{status, error, cause, stopDate}'
sfn get-execution-history --execution-arn "$ex4" | jq -c '[.events[] | .type]'

step "Service integrations: SQS sendMessage, DynamoDB putItem, Lambda (if it runs), Retry and Catch"
q="$(aws sqs create-queue --queue-name probe-sfn-q --query QueueUrl --output text)"
aws dynamodb create-table --table-name probe-sfn-t --attribute-definitions AttributeName=id,AttributeType=S --key-schema AttributeName=id,KeyType=HASH --billing-mode PAY_PER_REQUEST >/dev/null
sleep 1
idef="{
 \"StartAt\": \"Send\",
 \"States\": {
  \"Send\": {\"Type\": \"Task\", \"Resource\": \"arn:aws:states:::sqs:sendMessage\", \"Parameters\": {\"QueueUrl\": \"$q\", \"MessageBody.$\": \"States.JsonToString(\$)\"}, \"ResultPath\": \"\$.sent\", \"Next\": \"Put\"},
  \"Put\": {\"Type\": \"Task\", \"Resource\": \"arn:aws:states:::dynamodb:putItem\", \"Parameters\": {\"TableName\": \"probe-sfn-t\", \"Item\": {\"id\": {\"S.$\": \"\$.id\"}}}, \"ResultPath\": \"\$.put\", \"Next\": \"Missing table\"},
  \"Missing table\": {\"Type\": \"Task\", \"Resource\": \"arn:aws:states:::dynamodb:getItem\", \"Parameters\": {\"TableName\": \"nope\", \"Key\": {\"id\": {\"S\": \"x\"}}},
     \"Retry\": [{\"ErrorEquals\": [\"States.ALL\"], \"MaxAttempts\": 1, \"IntervalSeconds\": 1}],
     \"Catch\": [{\"ErrorEquals\": [\"States.ALL\"], \"ResultPath\": \"\$.caught\", \"Next\": \"Done\"}], \"End\": true},
  \"Done\": {\"Type\": \"Succeed\"}
 }}"
ism="$(aws stepfunctions create-state-machine --name probe-integrations --definition "$idef" --role-arn "$role" --query stateMachineArn --output text 2>&1)"
echo "$ism"
ex5="$(aws stepfunctions start-execution --state-machine-arn "$ism" --input '{"id":"i1"}' --query executionArn --output text)"
wait_exec "$ex5"
sfn describe-execution --execution-arn "$ex5" | jq -c '{status, error, cause, output: (.output | fromjson? // .)}'
sfn get-execution-history --execution-arn "$ex5" | jq -c '[.events[] | .type]'
aws sqs receive-message --queue-url "$q" --output json | jq -c '.Messages[0].Body'
aws dynamodb get-item --table-name probe-sfn-t --key '{"id":{"S":"i1"}}' --output json | jq -c .Item

step "Callback: sqs:sendMessage.waitForTaskToken, then SendTaskSuccess"
cdef="{\"StartAt\":\"Ask\",\"States\":{\"Ask\":{\"Type\":\"Task\",\"Resource\":\"arn:aws:states:::sqs:sendMessage.waitForTaskToken\",\"Parameters\":{\"QueueUrl\":\"$q\",\"MessageBody\":{\"token.$\":\"\$\$.Task.Token\"}},\"HeartbeatSeconds\":600,\"End\":true}}}"
csm="$(aws stepfunctions create-state-machine --name probe-callback --definition "$cdef" --role-arn "$role" --query stateMachineArn --output text)"
ex6="$(aws stepfunctions start-execution --state-machine-arn "$csm" --query executionArn --output text)"
sleep 2
sfn describe-execution --execution-arn "$ex6" | jq -c '{status}'
sfn get-execution-history --execution-arn "$ex6" | jq -c '[.events[] | .type]'
tok="$(aws sqs receive-message --queue-url "$q" --max-number-of-messages 10 --output json | jq -r '[.Messages[].Body | fromjson? | .token // empty][0]')"
echo "token: ${tok:0:40}…"
check "a pending token is visible only from the message (AWS: TaskScheduled's parameters hold it too)"
sfn get-execution-history --execution-arn "$ex6" | jq -c '[.events[] | select(.type=="TaskScheduled") | .taskScheduledEventDetails.parameters][0]' | head -c 300; echo
sfn send-task-success --task-token "$tok" --task-output '{"approved":true}' | jq -c .
wait_exec "$ex6"
sfn describe-execution --execution-arn "$ex6" | jq -c '{status, output}'
sfn send-task-failure --task-token "$tok" --error X | head -2
check "AWS: a used token is TaskTimedOut or InvalidToken"

step "Activities: CreateActivity, a state using it, GetActivityTask, SendTaskFailure"
act="$(aws stepfunctions create-activity --name probe-activity --query activityArn --output text)"
asm="$(aws stepfunctions create-state-machine --name probe-act --definition "{\"StartAt\":\"Work\",\"States\":{\"Work\":{\"Type\":\"Task\",\"Resource\":\"$act\",\"End\":true}}}" --role-arn "$role" --query stateMachineArn --output text)"
ex7="$(aws stepfunctions start-execution --state-machine-arn "$asm" --input '{"job":1}' --query executionArn --output text)"
sleep 1
task="$(aws stepfunctions get-activity-task --activity-arn "$act" --worker-name probe --cli-read-timeout 70 --output json 2>&1)"
echo "$task" | jq -c '{input, token: (.taskToken | length)}'
sfn send-task-failure --task-token "$(echo "$task" | jq -r .taskToken)" --error WorkerFailed --cause "no luck" | jq -c .
wait_exec "$ex7"
sfn describe-execution --execution-arn "$ex7" | jq -c '{status, error, cause}'
sfn list-activities | jq -c '[.activities[].name]'

step "RedriveExecution of the failed run"
sfn redrive-execution --execution-arn "$ex2" | jq -c .
sleep 2
sfn describe-execution --execution-arn "$ex2" | jq -c '{status, redriveCount, redriveDate}'

step "EXPRESS: StartSyncExecution, and StartExecution of an express machine; its history"
esm="$(aws stepfunctions create-state-machine --name probe-express --type EXPRESS --definition '{"StartAt":"P","States":{"P":{"Type":"Pass","Result":{"ok":true},"End":true}}}' --role-arn "$role" --query stateMachineArn --output text)"
sfn start-sync-execution --state-machine-arn "$esm" --input '{"a":1}' | jq -c '{status, output, billingDetails}'
ex8="$(aws stepfunctions start-execution --state-machine-arn "$esm" --query executionArn --output text 2>&1)"
echo "$ex8"; sleep 1
sfn describe-execution --execution-arn "$ex8" | head -3
sfn list-executions --state-machine-arn "$esm" | head -3
check "AWS: express executions aren't listed or described (logs only); DescribeExecution fails"

step "TestState: a Pass with Parameters at DEBUG; a Choice"
sfn test-state --definition '{"Type":"Pass","Parameters":{"x.$":"$.a"},"ResultPath":"$.r","Next":"N"}' --role-arn "$role" --input '{"a":5}' --inspection-level DEBUG | jq -c '{status, output, nextState, inspectionData}'
sfn test-state --definition '{"Type":"Choice","Choices":[{"Variable":"$.a","NumericEquals":5,"Next":"Five"}],"Default":"Other"}' --role-arn "$role" --input '{"a":5}' | jq -c '{status, nextState}'

step "UpdateStateMachine, PublishStateMachineVersion, aliases"
sfn update-state-machine --state-machine-arn "$long" --definition '{"StartAt":"W","States":{"W":{"Type":"Wait","Seconds":1,"End":true}}}' --publish --version-description v2 | jq -c .
sfn list-state-machine-versions --state-machine-arn "$long" | jq -c '[.stateMachineVersions[].stateMachineVersionArn]'
v="$(aws stepfunctions list-state-machine-versions --state-machine-arn "$long" --query 'stateMachineVersions[0].stateMachineVersionArn' --output text)"
sfn create-state-machine-alias --name live --routing-configuration "stateMachineVersionArn=$v,weight=100" | jq -c .

step "JSONata state machine"
jdef='{"QueryLanguage":"JSONata","StartAt":"P","States":{"P":{"Type":"Pass","Output":{"double":"{% $states.input.n * 2 %}"},"End":true}}}'
jsm="$(aws stepfunctions create-state-machine --name probe-jsonata --definition "$jdef" --role-arn "$role" --query stateMachineArn --output text 2>&1)"
ex9="$(aws stepfunctions start-execution --state-machine-arn "$jsm" --input '{"n":21}' --query executionArn --output text 2>&1)"
wait_exec "$ex9"; sfn describe-execution --execution-arn "$ex9" | jq -c '{status, output, error}'

step "Tags; DescribeStateMachineForExecution"
sfn list-tags-for-resource --resource-arn "$sm" | jq -c .
sfn describe-state-machine-for-execution --execution-arn "$ex" | jq -c '{name, def: (.definition | length)}'

step "DeleteStateMachine: DELETING, then gone; its executions"
sfn delete-state-machine --state-machine-arn "$long" | jq -c .
sfn describe-state-machine --state-machine-arn "$long" | jq -c '{status}' 2>/dev/null | head -2
```

With a real execution role: integrations, callbacks, Express and paging:

```sh
#!/usr/bin/env bash
# Step Functions with a real execution role: integrations, callbacks, Lambda,
# Express workflows and TestState. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-sfn-2.sh
set -uo pipefail
sfn() { aws stepfunctions "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
wait_exec() {
  local s=""
  for _ in $(seq 1 60); do
    s="$(aws stepfunctions describe-execution --execution-arn "$1" --query status --output text 2>&1)"
    [ "$s" != RUNNING ] && { echo "status: $s"; return 0; }
    sleep 0.5
  done
  echo "status: still $s after 30 s"
}

step "An execution role states.amazonaws.com may assume, with a policy allowing everything"
role="$(aws iam create-role --role-name probe-sfn --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"states.amazonaws.com"},"Action":"sts:AssumeRole"}]}' --query Role.Arn --output text)"
aws iam put-role-policy --role-name probe-sfn --policy-name all --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"*","Resource":"*"}]}'
echo "$role"
step "The same role without a policy"
bare="$(aws iam create-role --role-name probe-sfn-bare --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"states.amazonaws.com"},"Action":"sts:AssumeRole"}]}' --query Role.Arn --output text)"

q="$(aws sqs create-queue --queue-name probe-sfn-q --query QueueUrl --output text)"
aws dynamodb create-table --table-name probe-sfn-t --attribute-definitions AttributeName=id,AttributeType=S --key-schema AttributeName=id,KeyType=HASH --billing-mode PAY_PER_REQUEST >/dev/null
sleep 1
idef="{
 \"StartAt\": \"Send\",
 \"States\": {
  \"Send\": {\"Type\": \"Task\", \"Resource\": \"arn:aws:states:::sqs:sendMessage\", \"Parameters\": {\"QueueUrl\": \"$q\", \"MessageBody.$\": \"States.JsonToString(\$)\"}, \"ResultPath\": \"\$.sent\", \"Next\": \"Put\"},
  \"Put\": {\"Type\": \"Task\", \"Resource\": \"arn:aws:states:::dynamodb:putItem\", \"Parameters\": {\"TableName\": \"probe-sfn-t\", \"Item\": {\"id\": {\"S.$\": \"\$.id\"}}}, \"ResultPath\": \"\$.put\", \"Next\": \"Missing table\"},
  \"Missing table\": {\"Type\": \"Task\", \"Resource\": \"arn:aws:states:::dynamodb:getItem\", \"Parameters\": {\"TableName\": \"nope\", \"Key\": {\"id\": {\"S\": \"x\"}}},
     \"Retry\": [{\"ErrorEquals\": [\"States.ALL\"], \"MaxAttempts\": 1, \"IntervalSeconds\": 1}],
     \"Catch\": [{\"ErrorEquals\": [\"States.ALL\"], \"ResultPath\": \"\$.caught\", \"Next\": \"Done\"}], \"End\": true},
  \"Done\": {\"Type\": \"Succeed\"}
 }}"
step "Integrations with the role: SQS, DynamoDB, a failing task retried then caught"
ism="$(aws stepfunctions create-state-machine --name probe-integrations --definition "$idef" --role-arn "$role" --query stateMachineArn --output text 2>&1)"
ex5="$(aws stepfunctions start-execution --state-machine-arn "$ism" --input '{"id":"i1"}' --query executionArn --output text)"
wait_exec "$ex5"
sfn describe-execution --execution-arn "$ex5" | jq -c '{status, error, cause, output: (.output // "" | fromjson? | keys)}'
sfn get-execution-history --execution-arn "$ex5" | jq -c '[.events[] | .type]'
sfn get-execution-history --execution-arn "$ex5" | jq -c '[.events[] | select(.type=="TaskFailed") | .taskFailedEventDetails | {error, cause: (.cause|tostring|.[0:120])}]'
sfn get-execution-history --execution-arn "$ex5" | jq -c '[.events[] | select(.type=="TaskScheduled")][0].taskScheduledEventDetails | keys'
aws sqs receive-message --queue-url "$q" --output json | jq -c '.Messages[0].Body'
aws dynamodb get-item --table-name probe-sfn-t --key '{"id":{"S":"i1"}}' --output json | jq -c .Item

step "The bare role (no policy): does the task get AccessDenied?"
bsm="$(aws stepfunctions create-state-machine --name probe-bare --definition "$idef" --role-arn "$bare" --query stateMachineArn --output text 2>&1)"
exb="$(aws stepfunctions start-execution --state-machine-arn "$bsm" --input '{"id":"i2"}' --query executionArn --output text)"
wait_exec "$exb"
sfn describe-execution --execution-arn "$exb" | jq -c '{status, error, cause: (.cause|tostring|.[0:200])}'

step "A role that doesn't exist, at create time"
sfn create-state-machine --name probe-norole --definition '{"StartAt":"P","States":{"P":{"Type":"Pass","End":true}}}' --role-arn arn:aws:iam::000000000000:role/nope | head -3

step "Lambda: a Node function, invoked by the Lambda integration"
mkdir -p /tmp/probe-fn && cat > /tmp/probe-fn/index.mjs <<'JS'
export const handler = async (event) => ({ doubled: (event.n ?? 0) * 2 })
JS
(cd /tmp/probe-fn && rm -f fn.zip && zip -q fn.zip index.mjs)
lrole="$(aws iam create-role --role-name probe-lambda --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' --query Role.Arn --output text)"
fn="$(aws lambda create-function --function-name probe-double --runtime nodejs22.x --handler index.handler --role "$lrole" --zip-file fileb:///tmp/probe-fn/fn.zip --query FunctionArn --output text 2>&1)"
echo "$fn"; sleep 3
lsm="$(aws stepfunctions create-state-machine --name probe-lambda --definition "{\"StartAt\":\"Call\",\"States\":{\"Call\":{\"Type\":\"Task\",\"Resource\":\"arn:aws:states:::lambda:invoke\",\"Parameters\":{\"FunctionName\":\"$fn\",\"Payload.$\":\"\$\"},\"OutputPath\":\"\$.Payload\",\"End\":true}}}" --role-arn "$role" --query stateMachineArn --output text)"
exl="$(aws stepfunctions start-execution --state-machine-arn "$lsm" --input '{"n":21}' --query executionArn --output text)"
wait_exec "$exl"
sfn describe-execution --execution-arn "$exl" | jq -c '{status, output, error, cause: (.cause|tostring|.[0:200])}'
sfn get-execution-history --execution-arn "$exl" | jq -c '[.events[] | .type]'

step "Callback: waitForTaskToken, then SendTaskSuccess; a used token again"
cdef="{\"StartAt\":\"Ask\",\"States\":{\"Ask\":{\"Type\":\"Task\",\"Resource\":\"arn:aws:states:::sqs:sendMessage.waitForTaskToken\",\"Parameters\":{\"QueueUrl\":\"$q\",\"MessageBody\":{\"token.$\":\"\$\$.Task.Token\",\"input.$\":\"\$\"}},\"HeartbeatSeconds\":600,\"End\":true}}}"
csm="$(aws stepfunctions create-state-machine --name probe-callback --definition "$cdef" --role-arn "$role" --query stateMachineArn --output text)"
ex6="$(aws stepfunctions start-execution --state-machine-arn "$csm" --input '{"ask":"approve?"}' --query executionArn --output text)"
sleep 2
sfn describe-execution --execution-arn "$ex6" | jq -c '{status}'
sfn get-execution-history --execution-arn "$ex6" | jq -c '[.events[] | .type]'
sfn get-execution-history --execution-arn "$ex6" | jq -c '[.events[] | select(.type=="TaskScheduled")][0].taskScheduledEventDetails | {resourceType, resource, heartbeatInSeconds, p: (.parameters|.[0:160])}'
tok="$(aws sqs receive-message --queue-url "$q" --max-number-of-messages 10 --output json | jq -r '[.Messages[]?.Body | fromjson? | .token // empty][0]')"
echo "token from the message: ${#tok} chars"
sfn send-task-heartbeat --task-token "$tok" | jq -c .
sfn send-task-success --task-token "$tok" --task-output '{"approved":true}' | jq -c .
wait_exec "$ex6"
sfn describe-execution --execution-arn "$ex6" | jq -c '{status, output}'
sfn send-task-success --task-token "$tok" --task-output '{}' 2>&1 | head -2
sfn send-task-success --task-token "bogus" --task-output '{}' 2>&1 | head -2

step "EXPRESS: StartSyncExecution, raw"
esm="$(aws stepfunctions create-state-machine --name probe-express --type EXPRESS --definition '{"StartAt":"P","States":{"P":{"Type":"Pass","Result":{"ok":true},"End":true}}}' --role-arn "$role" --query stateMachineArn --output text)"
aws stepfunctions start-sync-execution --state-machine-arn "$esm" --input '{"a":1}' --output json 2>&1 | head -20
step "EXPRESS with a failure"
fsm="$(aws stepfunctions create-state-machine --name probe-express-fail --type EXPRESS --definition '{"StartAt":"F","States":{"F":{"Type":"Fail","Error":"Nope","Cause":"because"}}}' --role-arn "$role" --query stateMachineArn --output text)"
aws stepfunctions start-sync-execution --state-machine-arn "$fsm" --output json 2>&1 | jq -c '{status, error, cause}'

step "TestState raw"
aws stepfunctions test-state --definition '{"Type":"Pass","Parameters":{"x.$":"$.a"},"ResultPath":"$.r","Next":"N"}' --role-arn "$role" --input '{"a":5}' --inspection-level DEBUG --output json 2>&1 | head -30
aws stepfunctions test-state --definition '{"Type":"Choice","Choices":[{"Variable":"$.a","NumericEquals":5,"Next":"Five"}],"Default":"Other"}' --role-arn "$role" --input '{"a":5}' --output json 2>&1 | head -10

step "Map with 40 items, MaxConcurrency 0: history length and paging"
msm="$(aws stepfunctions create-state-machine --name probe-map --definition '{"StartAt":"M","States":{"M":{"Type":"Map","ItemsPath":"$.xs","ItemProcessor":{"ProcessorConfig":{"Mode":"INLINE"},"StartAt":"P","States":{"P":{"Type":"Pass","End":true}}},"End":true}}}' --role-arn "$role" --query stateMachineArn --output text)"
xs="$(jq -nc '{xs: [range(0;40)]}')"
exm="$(aws stepfunctions start-execution --state-machine-arn "$msm" --input "$xs" --query executionArn --output text)"
wait_exec "$exm"
aws stepfunctions get-execution-history --execution-arn "$exm" --no-paginate --output json | jq -c '{n: (.events|length), next: (.nextToken != null)}'
aws stepfunctions get-execution-history --execution-arn "$exm" --no-paginate --max-results 1000 --output json | jq -c '{n: (.events|length), next: (.nextToken != null)}'

step "Event timestamps: millisecond resolution? (for a timeline)"
aws stepfunctions get-execution-history --execution-arn "$ex5" --output json | jq -c '[.events[0:4][] | .timestamp]'
step "DeleteStateMachine with executions"
sfn delete-state-machine --state-machine-arn "$ism" | jq -c .
sfn describe-state-machine --state-machine-arn "$ism" | jq -c '{status}'
sleep 2
sfn describe-state-machine --state-machine-arn "$ism" | head -2
sfn describe-execution --execution-arn "$ex5" | jq -c '{status}' | head -2
```

StartSyncExecution and TestState on the instance's own host, and Retry with Catch:

```sh
#!/usr/bin/env bash
# StartSyncExecution and TestState sent to the instance's own host, as the
# engine sends them (the CLI's sync- host prefix doesn't resolve). Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-sfn-3.sh
set -uo pipefail
key="$(awk -F' *= *' '/aws_access_key_id/ {print $2; exit}' "$AWS_SHARED_CREDENTIALS_FILE")"
secret="$(awk -F' *= *' '/aws_secret_access_key/ {print $2; exit}' "$AWS_SHARED_CREDENTIALS_FILE")"
call() {
  curl -s --cacert "$EMULATOR_CA" --aws-sigv4 "aws:amz:us-east-1:states" --user "$key:$secret" \
    -H "Content-Type: application/x-amz-json-1.0" -H "X-Amz-Target: AWSStepFunctions.$1" \
    --data "$2" "$EMULATOR_ENDPOINT/"
  echo
}
role="$(aws iam create-role --role-name probe-sfn --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"states.amazonaws.com"},"Action":"sts:AssumeRole"}]}' --query Role.Arn --output text)"
aws iam put-role-policy --role-name probe-sfn --policy-name all --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"*","Resource":"*"}]}'
esm="$(aws stepfunctions create-state-machine --name probe-express --type EXPRESS --definition '{"StartAt":"P","States":{"P":{"Type":"Pass","Result":{"ok":true},"End":true}}}' --role-arn "$role" --query stateMachineArn --output text)"
fsm="$(aws stepfunctions create-state-machine --name probe-express-fail --type EXPRESS --definition '{"StartAt":"F","States":{"F":{"Type":"Fail","Error":"Nope","Cause":"because"}}}' --role-arn "$role" --query stateMachineArn --output text)"
echo "== StartSyncExecution"
call StartSyncExecution "{\"stateMachineArn\":\"$esm\",\"input\":\"{\\\"a\\\":1}\"}"
call StartSyncExecution "{\"stateMachineArn\":\"$fsm\"}"
echo "== TestState DEBUG"
call TestState "{\"definition\":\"{\\\"Type\\\":\\\"Pass\\\",\\\"Parameters\\\":{\\\"x.\$\\\":\\\"\$.a\\\"},\\\"ResultPath\\\":\\\"\$.r\\\",\\\"Next\\\":\\\"N\\\"}\",\"roleArn\":\"$role\",\"input\":\"{\\\"a\\\":5}\",\"inspectionLevel\":\"DEBUG\"}"
echo "== TestState Choice"
call TestState "{\"definition\":\"{\\\"Type\\\":\\\"Choice\\\",\\\"Choices\\\":[{\\\"Variable\\\":\\\"\$.a\\\",\\\"NumericEquals\\\":5,\\\"Next\\\":\\\"Five\\\"}],\\\"Default\\\":\\\"Other\\\"}\",\"input\":\"{\\\"a\\\":5}\"}"
echo "== TestState with a mock (no role)"
call TestState "{\"definition\":\"{\\\"Type\\\":\\\"Task\\\",\\\"Resource\\\":\\\"arn:aws:states:::lambda:invoke\\\",\\\"Parameters\\\":{\\\"FunctionName\\\":\\\"x\\\"},\\\"End\\\":true}\",\"input\":\"{}\",\"mock\":{\"result\":\"{\\\"Payload\\\":1}\"}}"
echo "== Retry and Catch on a Fail-like task error: a Pass can't fail, so a Task on a missing table"
aws dynamodb list-tables >/dev/null
csm="$(aws stepfunctions create-state-machine --name probe-catch --definition '{"StartAt":"T","States":{"T":{"Type":"Task","Resource":"arn:aws:states:::dynamodb:getItem","Parameters":{"TableName":"nope","Key":{"id":{"S":"x"}}},"Retry":[{"ErrorEquals":["States.ALL"],"MaxAttempts":2,"IntervalSeconds":1}],"Catch":[{"ErrorEquals":["States.ALL"],"ResultPath":"$.caught","Next":"Done"}],"End":true},"Done":{"Type":"Succeed"}}}' --role-arn "$role" --query stateMachineArn --output text)"
ex="$(aws stepfunctions start-execution --state-machine-arn "$csm" --query executionArn --output text)"
sleep 6
aws stepfunctions describe-execution --execution-arn "$ex" --output json | jq -c '{status, error}'
aws stepfunctions get-execution-history --execution-arn "$ex" --output json | jq -c '[.events[].type]'
echo "== Catch with the specific error name"
csm2="$(aws stepfunctions create-state-machine --name probe-catch2 --definition '{"StartAt":"T","States":{"T":{"Type":"Task","Resource":"arn:aws:states:::dynamodb:getItem","Parameters":{"TableName":"nope","Key":{"id":{"S":"x"}}},"Catch":[{"ErrorEquals":["DynamoDB.ResourceNotFoundException"],"Next":"Done"}],"End":true},"Done":{"Type":"Succeed"}}}' --role-arn "$role" --query stateMachineArn --output text)"
ex2="$(aws stepfunctions start-execution --state-machine-arn "$csm2" --query executionArn --output text)"
sleep 3
aws stepfunctions describe-execution --execution-arn "$ex2" --output json | jq -c '{status, error}'
echo "== Catch on a Fail inside Parallel"
psm="$(aws stepfunctions create-state-machine --name probe-catch3 --definition '{"StartAt":"P","States":{"P":{"Type":"Parallel","Branches":[{"StartAt":"F","States":{"F":{"Type":"Fail","Error":"E1"}}}],"Catch":[{"ErrorEquals":["States.ALL"],"Next":"Done"}],"End":true},"Done":{"Type":"Succeed"}}}' --role-arn "$role" --query stateMachineArn --output text)"
ex3="$(aws stepfunctions start-execution --state-machine-arn "$psm" --query executionArn --output text)"
sleep 3
aws stepfunctions describe-execution --execution-arn "$ex3" --output json | jq -c '{status, error}'
```

## Plan

### Operations

- **Core:** ListStateMachines (the list; a machine's page finds its ARN there),
  DescribeStateMachine, ListExecutions (Executions, every page, polled while one runs),
  StartExecution (Start execution, Start again), DescribeExecution and GetExecutionHistory
  (an execution's page, polled every second while it runs).
- **Common:** SendTaskSuccess and SendTaskFailure (a waiting task's card), StopExecution,
  RedriveExecution, StartSyncExecution (Express), CreateStateMachine with
  ValidateStateMachineDefinition as it's typed, UpdateStateMachine (Edit definition),
  DeleteStateMachine, tags; IAM ListRoles, CreateRole and PutRolePolicy (the role picker and
  "Create a role for Step Functions").
- **Left out:** activities, versions, aliases, Map Runs (rare locally; the generic console has
  them), TestState (next iteration: test one state from the definition), SendTaskHeartbeat,
  a graph of the definition (an outline instead, for now), logging and tracing changes.

### Workflows

- Run and watch: Start execution, an input, Start; the execution's page follows it every second
  (DescribeExecution, GetExecutionHistory) until it ends.
- Why it failed: the error and cause above the tabs; Steps opens on the failed step, with its
  input, attempts and each error.
- Answer a callback: a waiting task shows its token, found in its parameters (or pasted), and
  Send success with an output, or Send failure with an error and cause.
- Again: Start again with the same input (a new execution, opened); Redrive when AWS says it can.
- Stop: Stop, confirmed.
- Definition: an outline (each state, its type, resource, where it goes), the JSON, Edit
  definition with ValidateStateMachineDefinition's findings as it's typed.
- Express: Start execution runs it synchronously and shows the result in the dialog.
- Try one: Create state machine with a starter, a role picker showing only roles that trust
  `states.amazonaws.com`, and "Create a role for Step Functions".

### Layouts

A. **State machines, a machine's page with tabs, an execution's page with tabs
   (recommended).** Like Lambda and CloudFormation: a list, a detail page, a child page.

   ```
   Step Functions > State machines > orders > 4d12…
   4d12… [RUNNING]                                     [Start again] [Stop]
   Started 19 Dec 15:45 · running for 3.2 s
   ┌ Approve is waiting for a callback ───────────────────────────────────┐
   │ Task token [MjY1YTYx…]                                               │
   │ Output [{}]            [Send success]   Error [Rejected] Cause [ ]   │
   │                                         [Send failure]               │
   └──────────────────────────────────────────────────────────────────────┘
   [Steps] [Input and output] [Events]
   State     Type      Status         Started after  Duration  Attempts
   Prepare   Pass      Succeeded      0 ms           1 ms
   Lookup    Task      Caught error   2 ms           1.1 s     2
   Approve   Task      Running        1.2 s          —         1
   ```

B. **Executions across state machines as the main page** (newest first, any machine), with the
   machines as a filter. Good for "what just ran", but a stack's machines and their definitions
   would need another page anyway.

C. **One page per machine with executions in a side panel** (like SQS's messages). Fewer pages,
   but an execution's steps, events and input need the room of a page.

Size of A: 3 plain `.ts` files (definition, history, map) plus roles and tabs, with tests; 12
pages, tabs and dialogs; the client and hooks. No new shadcn component and no new term.

### Decision

Layout A, Claude's call (delegated, 2026-12-19). No new term or rule. `@aws-sdk/client-sfn`
was approved by Andrew on 2026-12-19, pinned to 3.1184.0. The role the console creates allows
every action: the emulator is local, and a narrower policy would fail tasks for reasons that
have nothing to do with what the person is trying.

## Build

Built 2026-12-19, layout A.

- `src/engine`: `@aws-sdk/client-sfn` 3.1184.0 as a dev dependency (types only), the `SFN`
  namespace in `src/sdk.ts`.
- `api/stepfunctions/definition.ts`: a definition as an outline (each state, its depth, start,
  where it goes, its resource) and each Task's resource. `history.ts`: an execution's events as
  steps, paired by state name and, for task events, by resource against the definition (this
  release's `previousEventId` isn't causal); attempts, errors, a callback's token from its
  parameters. `map.ts`: the outputs as the console's types, ARNs, redrive, counts.
  `client.ts`, `queries.ts`: the calls and hooks; a running execution and its history poll
  every second, and a machine's executions every 3 s while one runs. The execution role comes from IAM's client.
- `features/stepfunctions/`: `state-machines-page.tsx`, `create-state-machine-dialog.tsx`
  (roles that trust `states.amazonaws.com`, Create a role for Step Functions),
  `definition-editor.tsx` (validated as typed), `state-machine-page.tsx` with
  `executions-tab.tsx`, `definition-tab.tsx`, `tags-tab.tsx`; `start-execution-dialog.tsx`
  (Express runs synchronously); `execution-page.tsx` with `callback-card.tsx`,
  `steps-tab.tsx`, `events-tab.tsx`; `roles.ts`, `tabs.ts`, `status.tsx`. Routes in
  `router.tsx`, the entry in `service-views.ts` (Application Integration, `RouteIcon`).
- Tests: `test/stepfunctions-history.test.ts` (events as the release recorded them: a
  Parallel with interleaved tasks, a retry then a Catch, a waiting callback),
  `stepfunctions-map.test.ts`. Smoke: a state machine with a role made for it; an execution
  waiting on `sqs:sendMessage.waitForTaskToken`, answered with Send success; its steps, output,
  definition outline and executions.

Left for the next iteration: a graph of the definition; TestState on one state of it; Lambda
integrations (the probe couldn't zip a function); activities, versions and aliases.

## Iterations

None yet.
