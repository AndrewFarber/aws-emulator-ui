# Lambda console (`lambda`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Compute · Custom console: Functions (`/lambda`: list, create from
inline Python or Node.js or an ECR image, delete) and a function's page (`/lambda/$fn`, with
tabs Test, Logs, Configuration, Versions and aliases, Triggers)

## Research

### Model

99 operations, all 99 implemented (restJson1, API 2015-03-31). The catalog also has three other
Lambda services (`lambdacore`, `lambdamicrovms`, `lambdaweb`), each with its own model; they are
separate services and out of scope here. The model's own docs, and AWS's developer guide as read
on 2026-12-18, now call a function a "Lambda Event Function" in places; the API's names are
unchanged (`CreateFunction`, `FunctionName`).

Model resources: `Function`, `FunctionVersionResource`, `FunctionAlias`, `EventSourceMapping`,
`Permission`, `ProvisionedConcurrencyConfig`, `LayerResource`, `LayerVersion`,
`CodeSigningConfigResource`, `CapacityProviderResource` and `DurableExecution`.

The nouns that matter for a console:

- Function: `CreateFunction`, `GetFunction` (configuration, `Code` with `Location`, a URL to
  download the package, or `ImageUri`; `Tags`; `Concurrency`), `GetFunctionConfiguration`,
  `ListFunctions` (paginated by `Marker`), `UpdateFunctionCode`, `UpdateFunctionConfiguration`,
  `DeleteFunction`. `FunctionConfiguration` has 42 members; beyond what the console shows today
  they include `Layers`, `Architectures`, `EphemeralStorage`, `LoggingConfig` (log format and
  log group), `DeadLetterConfig`, `TracingConfig`, `VpcConfig`, `FileSystemConfigs`,
  `SnapStart`, `CodeSha256`, `RevisionId` and `ImageConfigResponse`.
- Invoke: `Invoke` (`InvocationType` RequestResponse, Event or DryRun; `LogType` Tail; a
  `Qualifier`; `ClientContext`), `InvokeWithResponseStream` (a streaming output, which the
  engine's calls refuse), `InvokeAsync` (deprecated).
- Triggers: `EventSourceMapping` (create, get, update, delete, list; 28 input members, among
  them `FilterCriteria`, `MaximumBatchingWindowInSeconds`, `DestinationConfig`,
  `FunctionResponseTypes`, `StartingPosition` for streams); `Permission` (`AddPermission`,
  `RemovePermission`) with `GetPolicy`, the function's resource-based policy, which is how S3,
  SNS, EventBridge and API Gateway are allowed to invoke it.
- FunctionUrlConfig: create, get, update, delete, list (auth type, CORS, invoke mode).
- FunctionEventInvokeConfig: put, get, update, delete, list (retries, maximum event age,
  on-success and on-failure destinations for asynchronous invocations).
- Versions and aliases: `PublishVersion`, `ListVersionsByFunction`; `CreateAlias`, `GetAlias`,
  `UpdateAlias` (with `RoutingConfig`, a weighted second version), `DeleteAlias`,
  `ListAliases`.
- Layers: `PublishLayerVersion`, `ListLayers`, `ListLayerVersions`, `GetLayerVersion`,
  `GetLayerVersionByArn`, `DeleteLayerVersion`, layer version permissions. The model also has
  `CreateLayer`, `GetLayer`, `UpdateLayer` and `DeleteLayer` on a `LayerResource`; AWS's
  developer guide pages read for this research don't mention them (unverified whether AWS
  offers them).
- Concurrency: `Put/Get/DeleteFunctionConcurrency` (reserved), provisioned concurrency.
- Tags: `TagResource`, `UntagResource`, `ListTags`.
- Newer features: durable executions (19 operations: executions, their history and state,
  callbacks, jobs), capacity providers and scaling config (Lambda Managed Instances),
  recursion config, runtime management config, code signing, resource policies
  (`Put/Get/DeleteResourcePolicy`), `GetAccountSettings`.

The model's `Runtime` enum goes up to `python3.15`, `nodejs26.x`, `java25`, `dotnet10` and
`ruby4.0`. The console's inline editor offers only `python3.11`-`python3.13` and
`nodejs20.x`-`nodejs22.x` (`runtimes.ts`), while AWS's getting-started guide now uses Node.js 24
and Python 3.14. `runtimes.ts` says the emulator runs a .zip function's code in its own
process, without Docker: Python on an embedded interpreter (RustPython) and Node.js on an
embedded JavaScript engine (QuickJS); other runtimes and container images can be created but
not invoked. The probe should confirm this on 1.0.1296.

Resource types: `AWS::Lambda::Function`, `Alias`, `Version`, `EventSourceMapping`,
`EventInvokeConfig`, `LayerVersion` and `Permission` are created; `AWS::Lambda::Url`,
`AWS::Lambda::CodeSigningConfig` and `AWS::Lambda::LayerVersionPermission` are not. So a CDK
`addFunctionUrl()` deploys without its URL, though `CreateFunctionUrlConfig` is implemented and a
console could add one by hand.

Nothing a console wants is not implemented. One operation it might want, can't be called:
`InvokeWithResponseStream`, since calls refuse streaming operations.

### Console before iteration 2

Two pages and their dialogs, from `src/frontend/src/features/lambda/` and
`src/frontend/src/api/lambda/` (about 3,100 lines), with the label "Functions" in the left
panel:

- **Functions** (`/lambda`): a table of name, runtime, handler, memory, timeout, last modified
  and state, from `ListFunctions` (all pages) and then `GetFunctionConfiguration` per function,
  because `ListFunctions` leaves out `State` and `LastUpdateStatus`. Delete per row, confirmed.
  **Create function**: a name; an execution role picked from IAM, or "Create basic execution
  role" (`emulator-ui-lambda-role` with `AWSLambdaBasicExecutionRole`); memory, timeout and
  environment variables; and either inline code (one file, a runtime from five, a handler, a
  hello-world template, zipped in the renderer) or a container image picked from an ECR
  repository's tags. It waits until the function is `Active`.
- **A function** (`/lambda/$fn`, from `GetFunction`, polled while it's settling): the name,
  state, runtime and ARN, a Delete button, and four tabs:
  - **Test**: an event (JSON, checked), a qualifier (`$LATEST`, a version or an alias), Run
    test (`Invoke`, RequestResponse with the log tail), then the status, the function error,
    the payload pretty-printed, the decoded 4 KB log tail, and "Open log group" (the CloudWatch
    Logs console), with a note when the log group doesn't exist yet.
  - **Configuration**: ARN, description, package type, runtime, handler, role, memory,
    timeout, state, last update, last modified, log group, image URI or code size, and the
    environment variables. **Edit configuration** (description, role, handler, memory,
    timeout, variables) and **Update code** (inline code again, or another image).
  - **Versions and aliases**: versions (`ListVersionsByFunction`), Publish version; aliases
    (`ListAliases`), Create alias, Delete alias.
  - **Triggers**: event source mappings (`ListEventSourceMappings`): source (an SQS queue links
    to its page), batch size, state, last result, last modified, an enabled switch, delete.
    **Add trigger** for an SQS queue only (queue picker, batch size 1-10), with a button that
    attaches `AWSLambdaSQSQueueExecutionRole` to the function's role (shown whether or not
    the role has it).

What's missing or awkward, against the use cases below:

- **The function's code can't be seen.** The Update code dialog says so and starts from the
  hello-world handler, so updating code throws away what was there, including everything a
  stack deployed. `GetFunction`'s `Code.Location` is a URL to download the package; the
  renderer can't fetch it (strict CSP), but the engine could, as it does S3 bodies.
- **Code is one inline file.** No .zip upload, no folder, no second file; a stack's asset
  (many files, `node_modules`) can't be edited or replaced from here.
- **Testing is one unsaved event.** No saved events per function, no templates for the events
  other services send (SQS, S3, SNS, EventBridge, API Gateway), no asynchronous invoke (Event)
  to exercise retries and destinations, and the result doesn't pick out the duration, memory
  used or request ID from the REPORT line.
- **Logs stop at the 4 KB tail.** Invocations a trigger caused (an SQS message, an S3 put)
  don't show on the function's page; the person goes to the log group and finds the stream.
- **Triggers show only event source mappings, and add only SQS.** What a stack wired through
  the resource-based policy (S3 notifications, SNS subscriptions, EventBridge rules, API
  Gateway routes) is invisible: there's no `GetPolicy`. A mapping's filter criteria, batching
  window and failure destination don't show.
- **No function URL**, though it's the quickest way to call a function with curl, and the
  release doesn't create `AWS::Lambda::Url` from a stack.
- **Configuration leaves out** layers, architecture, ephemeral storage, logging config,
  dead-letter queue, tracing, VPC, reserved concurrency, asynchronous invocation config
  (retries, destinations), tags, `CodeSha256` and `RevisionId`. Runtime can't be changed except
  through Update code.
- **Aliases can't be repointed** (`UpdateAlias`) or weighted; versions can't be invoked from
  their row.
- **No layers**, though CDK's `LayerVersion` is created and layers show nowhere.
- **The list** makes one call per function after `ListFunctions`; a stack with dozens of
  functions (CDK adds provider functions for custom resources) makes dozens of calls on every
  refresh. No filter by name or runtime.
- **Runtimes**: the inline editor lags the model (no `python3.14`, `nodejs24.x`).

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation | TypeScript | TypeScript, Lambda only | Python |
| --- | --- | --- | --- |
| Invoke | 18,336 | 3,832 | 9,376 |
| GetFunction | 1,024 (CloudFront's too) | 789 | |
| CreateFunction | 1,020 (CloudFront's, AppSync's too) | 823 | 1,840 |
| ListFunctions | 846 (CloudFront's, AppSync's too) | 678 | |
| GetPolicy | 656 (IAM's too) | 131 | |
| DeleteFunction | 600 (CloudFront's, AppSync's too) | 435 | |
| UpdateFunctionConfiguration | 505 | | |
| GetFunctionConfiguration | 460 | | |
| CreateAlias | 448 (KMS's too) | 104 | |
| UpdateFunctionCode | 438 | | 1,282 |
| AddPermission | 414 | | 1,022 |
| UpdateAlias | 254 (KMS's too) | | |
| PublishVersion | 225 | | |
| ListEventSourceMappings | 211 | | |
| CreateEventSourceMapping | 197 | | 161 |
| CreateFunctionUrlConfig | 171 | | |
| ListVersionsByFunction | 160 | | |
| PublishLayerVersion | 159 | | |
| PutFunctionConcurrency | 152 | | |
| UpdateEventSourceMapping | 134 | | |
| InvokeWithResponseStream | 119 | | |
| ListLayers | 113 | | |
| PutFunctionEventInvokeConfig | 109 | | |

Counts are GitHub's estimates, with forks, vendored code and tests. TypeScript counts
`"<Op>Command"`. Several command names are shared with other services' SDKs (marked), so the
third column, which also needs `"client-lambda"` (the Lambda client's package) in the same
file, is the fairer one for those, though it undercounts. A bare
Python `invoke(` or `create_function(` is too common to count, so the Python column counts
`"lambda_client.<op>("`, calls on a variable of that name only.

- **AWS's basics scenario** (JavaScript v3): create an IAM role and a function with its code,
  invoke it, update its code and add an environment variable, invoke again and show the
  execution log, list functions, clean up. Single actions shown: CreateFunction,
  DeleteFunction, GetFunction, Invoke, ListFunctions, UpdateFunctionCode,
  UpdateFunctionConfiguration. Its scenarios invoke functions from API Gateway, an EventBridge
  schedule, Cognito triggers and a browser; the serverless examples section has functions
  triggered by SQS, SNS, S3, DynamoDB, Kinesis and others.
  [javascript_3_lambda_code_examples](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_lambda_code_examples.html)
- **The CDK** (`aws_lambda`): `Function` makes the function and, unless given one, its
  execution role; `Code.fromAsset` uploads a zipped folder through the bootstrap bucket,
  `DockerImageFunction` an image. Props set environment, architecture, VPC, ephemeral storage,
  reserved concurrency, timeout, recursive loop, SnapStart, durable config, tracing, file
  systems, a dead-letter queue, logging format and level, and a log group (`logRetention`, the
  legacy option, is a custom resource). `currentVersion` and `addAlias` make versions and
  aliases; `addFunctionUrl` a URL (not created by this release); `grantInvoke` and
  `addPermission` statements in the resource-based policy; `addEventSource` event source
  mappings (SQS, DynamoDB, Kinesis); EventBridge targets add permissions; `LayerVersion` makes
  layers. Every CDK custom resource is itself backed by a Lambda function (provider framework,
  `AwsCustomResource`, `BucketDeployment`, `logRetention`), so an assembly deployed with its
  custom resources kept leaves those functions on the instance too.
  [aws_lambda readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_lambda-readme.html)
- **The sample stack** (`src/engine/test/cdk-deployment/python-cdk/sample_stack.py`) has one Python 3.12 function
  from an asset folder.

Tiers:

- **Core:** ListFunctions, GetFunction, GetFunctionConfiguration, Invoke, CreateFunction,
  UpdateFunctionCode, UpdateFunctionConfiguration, DeleteFunction. Every count's top and the
  whole basics scenario.
- **Common:** AddPermission, GetPolicy, RemovePermission (every trigger a stack wires from S3,
  SNS, EventBridge or API Gateway is a policy statement); event source mappings (CDK's
  `addEventSource`, the SQS console's natural partner); PublishVersion, ListVersionsByFunction
  and aliases with UpdateAlias (CDK's `currentVersion`, `addAlias`); function URLs (171, and the
  quickest local trigger); PutFunctionEventInvokeConfig and its siblings (CDK's `onSuccess`,
  `onFailure`, `retryAttempts`); layers (PublishLayerVersion, ListLayers, ListLayerVersions,
  GetLayerVersion, DeleteLayerVersion); reserved concurrency (152; a 0 is how people pause a
  function); tags (cheap to show).
- **Rare or production-only:** provisioned concurrency, capacity providers and scaling config
  (Managed Instances), code signing, runtime management, recursion config, account settings,
  layer version permissions, resource policies, `InvokeAsync` (deprecated),
  `InvokeWithResponseStream` (119; can't be called through the engine), and durable executions
  (new; the CDK has `durableConfig`, so worth a look in a later iteration once the probe shows
  whether the release runs them).

### Use cases

For a person running the emulator locally, most frequent first:

1. Run a function with an event and see what it did: its payload, the error with its stack
   trace, the log lines, how long it took. The inner loop of writing a handler.
2. Inspect what a stack deployed: the functions (theirs and the CDK's provider functions), each
   one's code, handler, runtime, environment variables, role, layers and limits, and what
   invokes it.
3. Trigger a flow elsewhere and watch the function run: send an SQS message, put an S3 object,
   publish to SNS, put an EventBridge event or call an API route, then see the invocations it
   caused and their logs, without hunting for the log stream.
4. Change code or settings without a `cdk deploy`: edit the handler in place or upload a new
   .zip, change an environment variable, raise the timeout, then test again.
5. Keep a few named test events per function, started from the shapes other services send
   (an SQS batch, an S3 put, an API Gateway 2.0 request), and rerun them.
6. Wire a trigger by hand: an SQS or stream mapping, a function URL to curl, a permission for
   S3, SNS or EventBridge.
7. Debug asynchronous failures: retries, maximum event age, the on-failure destination or
   dead-letter queue, and invoking asynchronously to exercise them.
8. Reset state: delete functions (including leftover provider functions), their mappings, and
   their log groups.
9. Versions and aliases: publish, repoint an alias, try a weighted alias. Rarer locally.

### How AWS presents it

Researched 2026-12-18 from Lambda's developer guide; items marked (unverified) come from general
knowledge of the console, not from a page read. The guide's pages now say "Event Functions
page" for the list.

- **Create:** "Create Event Function", **Author from scratch** with a **Function name**,
  **Runtime** (Node.js 24 or Python 3.14 in the guide) and architecture (x86_64); Lambda makes
  a Hello world function and an execution role that may write to CloudWatch Logs. Under
  **Advanced settings**, a **Function URL**. Blueprints and container images as other options
  (unverified). Delete: **Actions**, **Delete**, typing `confirm`.
  [getting-started](https://docs.aws.amazon.com/lambda/latest/dg/getting-started.html)
- **Code tab:** a code editor with a file explorer (`index.mjs` or `lambda_function.py`), a
  **DEPLOY** section with **Deploy**, and a **TEST EVENTS** section: **Create test event**
  (**Event Name**, **Event JSON**), a run icon beside each saved event, and an **OUTPUT** tab
  with `Status: Succeeded`, the response and the function logs. Logs of invocations made
  outside the console are only in CloudWatch.
  [getting-started](https://docs.aws.amazon.com/lambda/latest/dg/getting-started.html)
- **Test tab:** **Create new event** or **Edit saved event**, a **Template** for the event, a
  **Name**, **Event sharing settings** **Private** (up to 10 per function) or **Shareable**
  (kept in an EventBridge schema registry, `lambda-testevent-schemas`); **Test**, then
  **Details** under **Execution result**. An unsaved event lasts the session. **CloudWatch Logs
  Live Tail** in the Test event pane: the function's log group selected (up to five), an
  optional filter pattern, **Start** and **Stop**; unlike the 4 KB tail, it covers asynchronous
  invocations too.
  [testing-functions](https://docs.aws.amazon.com/lambda/latest/dg/testing-functions.html),
  [monitoring-cloudwatchlogs-view](https://docs.aws.amazon.com/lambda/latest/dg/monitoring-cloudwatchlogs-view.html)
- **Monitor tab:** **View CloudWatch logs** opens the log group; streams are named
  `YYYY/MM/DD[version][environment id]`; every invocation writes START, END and REPORT, the
  REPORT line with Duration, Billed Duration, Memory Size, Max Memory Used and Init Duration.
  Metric graphs (unverified).
  [monitoring-cloudwatchlogs-view](https://docs.aws.amazon.com/lambda/latest/dg/monitoring-cloudwatchlogs-view.html)
- **Configuration tab:** sections in a side list. **Function URL**: **Create function URL**,
  **Auth type** (AWS_IAM or NONE), **Configure cross-origin resource sharing (CORS)**; the URL
  then shows in the **Function overview**. **Permissions**: **Resource-based policy
  statements**, with **Edit** (a JSON editor) and **Delete**.
  [urls-configuration](https://docs.aws.amazon.com/lambda/latest/dg/urls-configuration.html),
  [access-control-resource-based](https://docs.aws.amazon.com/lambda/latest/dg/access-control-resource-based.html).
  The other sections (General configuration, Triggers, Destinations, Environment variables,
  Tags, VPC, Concurrency, Asynchronous invocation, Code signing, File systems) are unverified:
  the page read is an index of topics, not of the tab.
  [configuration-function-common](https://docs.aws.amazon.com/lambda/latest/dg/configuration-function-common.html)
- **Aliases tab:** **Create alias** with **Name**, **Description**, **Version** and an
  optional **Weighted alias**. A Versions tab with Publish new version (unverified).
  [configuration-aliases](https://docs.aws.amazon.com/lambda/latest/dg/configuration-aliases.html)
- **Function overview** (unverified): a diagram of the function with its triggers and
  destinations, **Add trigger** and **Add destination**, the function URL and ARN to copy.
  Layers as a page of its own in the left navigation (unverified).
- **Invocation** (read): the console's test, the SDK, the Invoke API, the CLI and function
  URLs, synchronous (RequestResponse) or asynchronous (Event, retried, with destinations).
  [lambda-invocation](https://docs.aws.amazon.com/lambda/latest/dg/lambda-invocation.html)

### How others present it

- **AWS Toolkit for VS Code:** **Invoke in the cloud** opens a **Remote invoke configuration**
  with a **Payload**, output to the terminal's OUTPUT tab; **Download** opens a function's code
  in the editor (Node.js and Python only) with a launch configuration to debug it; **Upload
  Lambda...** replaces the code with a **ZIP Archive** or a **Directory**. Worth taking: show
  the deployed code, and upload a folder or a .zip.
  [remote-lambda](https://docs.aws.amazon.com/toolkit-for-vscode/latest/userguide/remote-lambda.html)
- **AWS SAM CLI:** `sam local invoke --event <file>` runs a function with an event file,
  `--env-vars` overrides environment variables per function, and the output is the START, END
  and REPORT lines then the result; `sam local generate-event` makes sample events per
  service (`apigateway http-api-proxy`, and others). Worth taking: event templates per
  service; an invocation's REPORT line read into duration and memory.
  [using-sam-cli-local-invoke](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/using-sam-cli-local-invoke.html)
- **Azure Functions (portal):** a function app's **Environment variables**, **App settings**
  tab with **Show values** and **+ Add** (Name, Value); log streaming that shows the same as the
  portal's **Test** tab output; **Live Metrics Stream** for near-real-time logs. A Code + Test
  page with a Test/Run panel (method, query, headers, body, output and logs), **Get function
  URL**, and an Invocations list under Monitor (unverified: not on the pages read). Worth
  taking: values hidden until shown; a live log stream beside the test.
  [functions-how-to-use-azure-function-app-settings](https://learn.microsoft.com/en-us/azure/azure-functions/functions-how-to-use-azure-function-app-settings),
  [functions-monitoring](https://learn.microsoft.com/en-us/azure/azure-functions/functions-monitoring)
- **Google Cloud Run functions:** each function is deployed as a Cloud Run service, its source
  built into a container; the console shows it in the Cloud Run section, with triggers set at
  deployment. Source, Testing and Logs tabs per function (unverified: not on the page read).
  [comparison](https://docs.cloud.google.com/run/docs/functions/comparison)
- **LocalStack's resource browser:** lists AWS Lambda under Compute; the page read says
  nothing more about its Lambda pages.
  [resource-browser](https://docs.localstack.cloud/aws/connecting/console/resource-browser/)

Ideas ranked for a person running the emulator locally:

1. Show the function's code: download the package through `GetFunction`'s `Code.Location` (in
   the engine), list its files, view any of them, and edit a file and deploy it back in the
   same package (AWS's Code tab, the Toolkit's Download). Updating code then no longer starts
   from hello-world.
2. Saved test events per function, started from templates for what other services send (SQS,
   S3, SNS, EventBridge, API Gateway 2.0), with a result that reads the REPORT line (duration,
   billed duration, memory used), the request ID, the payload and the logs; Event invocation
   as an option (AWS's Test tab, SAM's generate-event).
3. Recent invocations on the function's page: the log group's newest streams and events,
   polled while open, so a flow triggered elsewhere shows up there (AWS's Live Tail, Azure's
   log stream). Reuses the CloudWatch Logs console's calls.
4. One Triggers list for everything that invokes the function: event source mappings of any
   source, and the resource-based policy's statements (S3, SNS, EventBridge, API Gateway),
   each linking to that service's console; add a function URL with a curl example, and add
   permissions (AWS's function overview, the API Gateway notes' idea 2).
5. Configuration made complete: layers, architecture, ephemeral storage, logging config,
   dead-letter queue, tracing, VPC, reserved concurrency (with 0 as "pause"), asynchronous
   invocation (retries, maximum age, destinations), tags; environment variables hidden until
   shown (Azure).
6. Upload a .zip or a folder as code, and change the runtime (the Toolkit's Upload Lambda).
7. Repoint and weight an alias, invoke a version from its row; a Layers page with versions and
   the functions using each.
8. A faster list: `ListFunctions` alone, with state filled in only for the rows shown or on
   demand, and a filter by name or runtime.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- CreateFunction is Pending, then Active; the log group is `/aws/lambda/<name>`.
  `Code.Location` is a presigned URL on the instance.
- **Invoke runs Python and Node** (an ES module, and CommonJS with `require` of the AWS SDK),
  python3.14 and nodejs24.x included; the log tail has START, END and a REPORT line with
  Duration, Billed Duration, Memory Size, Max Memory Used and, on a cold start, Init Duration.
  The environment has `AWS_LAMBDA_LOG_GROUP_NAME` and the region, but no endpoint variable.
- A raised error is `FunctionError: Unhandled`; a timeout is a RuntimeError, not AWS's
  `Task timed out` text. **Code runs as the function's role, and IAM is enforced**: boto3's
  ListBuckets was AccessDenied with only the basic execution role.
- Event and DryRun invocations; configuration and code updates; layers on the path; versions
  and weighted aliases; resource policies; **S3 notifications and SQS event source mappings
  invoke the function** (with filters); reserved concurrency 0 throttles.
- A function URL is served on the instance (`/_aws/lambda-url/<id>/`) but answered 403 with
  auth NONE and no `lambda:InvokeFunctionUrl` permission. A failure destination needs the role's
  permission. A container image from a missing repository is refused at creation.

The dev shell has no python3 or zip, so the probe's packages were written by a small Node
script (stored entries, `node:zlib`'s CRC-32) in place of the Python block; the rest ran as
written. `unzip` is missing too, so the downloaded package wasn't listed.

What the probe should look for, from the model and AWS's docs:

- `CreateFunction`: `State` `Pending` then `Active` (the waiter `function-active-v2`), and
  `LoggingConfig.LogGroup` `/aws/lambda/<name>`; which of `Architectures`, `EphemeralStorage`,
  `TracingConfig`, `RevisionId` and `CodeSha256` are filled.
- `GetFunction`: what `Code.Location` is, and whether curl can download the .zip from it with
  the instance's CA; idea 1 depends on it. `Tags` and `Concurrency` filled.
- `ListFunctions`: whether it leaves out `State` as AWS does (the console's extra call per
  function depends on it), and paging with `MaxItems` and `NextMarker`.
- `Invoke`: the 4 KB tail with START, END and REPORT (Duration, Billed Duration, Memory Size,
  Max Memory Used), the request ID, `ExecutedVersion`; `Event` answering 202 and `DryRun` 204;
  an exception as `FunctionError` `Unhandled` with `errorMessage`, `errorType` and
  `stackTrace`; a timeout as "Task timed out after 2.00 seconds".
- Runtimes: Python 3.12 and 3.14; Node.js 20, 22 and 24 as an ES module (`.mjs`) and as
  CommonJS (`index.js`, which CDK assets and its provider functions use); whether `require` of
  the AWS SDK works in Node and `import boto3` in Python, and whether a call from inside a
  function reaches the same instance (the environment's variables, an endpoint override).
- A container image function: the state it settles in, and the error `Invoke` gives.
- CloudWatch Logs: the log group appearing, stream names, the asynchronous invocation's lines.
- `UpdateFunctionConfiguration` and `UpdateFunctionCode`: `LastUpdateStatus` `InProgress`
  then `Successful` (the waiter `function-updated-v2`), `RevisionId` and `CodeSha256` moving,
  new variables reaching the code, `LogFormat` JSON changing the log lines.
- Layers: `PublishLayerVersion`, `ListLayers`, `ListLayerVersions`, `GetLayerVersion`'s
  `Content.Location`, and a function importing from the layer's `python/` folder.
- Versions and aliases: `PublishVersion`, invoking through an alias, `UpdateAlias` with a
  weighted second version answering from both versions.
- Permissions: `AddPermission` for S3 and EventBridge, `GetPolicy` as a JSON string,
  `RemovePermission`; an S3 notification invoking the function.
- An SQS event source mapping: `Creating` then `Enabled`, filter criteria dropping a message
  that doesn't match, `LastProcessingResult`, `Disabling` then `Disabled`.
- Asynchronous invocation config: no retries and an SQS on-failure destination receiving an
  invocation record (`requestPayload`, `responsePayload`, `condition`).
- Function URL: its form (`<id>.lambda-url.<region>.on.aws` or the instance's host), whether
  curl reaches the function with a payload format 2.0 event, and CORS.
- Reserved concurrency 0 throttling with `TooManyRequestsException`.
- Tags by the function's ARN; `GetAccountSettings`.
- `DeleteFunction`: `ResourceNotFoundException` afterwards; whether its event source mapping
  and log group stay, as on AWS.

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes Lambda on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-lambda.sh
# Needs jq, curl, unzip and python3 (to build the .zip packages).
set -uo pipefail

tmp="$(mktemp -d)"
lam() { aws lambda "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
# Invokes a function with a JSON event; prints the output's members, the decoded
# log tail and the payload.
invoke() {
  local fn="$1" event="$2"
  shift 2
  aws lambda invoke --function-name "$fn" --cli-binary-format raw-in-base64-out \
    --payload "$event" --log-type Tail "$@" --output json "$tmp/out.json" >"$tmp/meta.json" 2>&1
  jq '{StatusCode, FunctionError, ExecutedVersion}' "$tmp/meta.json" 2>/dev/null ||
    cat "$tmp/meta.json"
  jq -r '.LogResult // empty' "$tmp/meta.json" 2>/dev/null | base64 -d 2>/dev/null
  printf 'payload: '
  head -c 1000 "$tmp/out.json" 2>/dev/null
  echo
}

region="$(aws configure get region || echo us-east-1)"
account="$(aws sts get-caller-identity --query Account --output text)"

step "Packages: Python echo (prints env and event), Node echo (ES module and CommonJS),"
step "a Python function that fails, one that sleeps, one that calls S3 with boto3, a layer"
python3 -I - "$tmp" <<'EOF'
import os, sys, zipfile
d = sys.argv[1]
files = {
    "py-echo": {"index.py": '''import json, os, sys
def handler(event, context):
    print("Received event:", json.dumps(event))
    print("request id:", context.aws_request_id, "remaining ms:",
          context.get_remaining_time_in_millis())
    keys = sorted(k for k in os.environ if k.startswith(("AWS_", "LAMBDA_", "_")))
    return {"event": event, "env": {k: os.environ[k] for k in keys
            if "SECRET" not in k and "TOKEN" not in k},
            "custom": os.environ.get("GREETING"), "python": sys.version}
''', "lib/helper.py": "VALUE = 42\n"},
    "node-esm": {"index.mjs": '''export const handler = async (event, context) => {
  console.log("Received event:", JSON.stringify(event))
  return { event, requestId: context.awsRequestId, node: process.version }
}
'''},
    "node-cjs": {"index.js": '''exports.handler = async (event) => {
  console.log("cjs got", JSON.stringify(event))
  return { ok: true, sdk: (() => { try { require("@aws-sdk/client-s3"); return "found" }
                                   catch (e) { return String(e) } })() }
}
'''},
    "py-fail": {"index.py": '''def handler(event, context):
    raise ValueError("probe failure: " + str(event.get("why")))
'''},
    "py-sleep": {"index.py": '''import time
def handler(event, context):
    time.sleep(event.get("seconds", 5))
    return "woke"
'''},
    "py-boto3": {"index.py": '''def handler(event, context):
    import boto3
    s3 = boto3.client("s3")
    return [b["Name"] for b in s3.list_buckets()["Buckets"]]
'''},
    "layer": {"python/probe_layer.py": "MESSAGE = 'from the layer'\n"},
    "py-layer": {"index.py": '''def handler(event, context):
    import probe_layer
    return probe_layer.MESSAGE
'''},
}
for name, content in files.items():
    with zipfile.ZipFile(os.path.join(d, name + ".zip"), "w") as z:
        for path, code in content.items():
            z.writestr(path, code)
EOF
role="$(aws iam create-role --role-name probe-lambda-role \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  --query Role.Arn --output text)"
aws iam attach-role-policy --role-name probe-lambda-role \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole

step "CreateFunction (Python, with env, tags, description); State right after, then the waiter"
lam create-function --function-name probe-py --runtime python3.12 --handler index.handler \
  --role "$role" --zip-file "fileb://$tmp/py-echo.zip" --timeout 5 --memory-size 256 \
  --description "probe echo" --environment 'Variables={GREETING=hello}' \
  --tags team=probe,stage=test \
  --query '{State:State,LastUpdateStatus:LastUpdateStatus,CodeSha256:CodeSha256,Version:Version}'
aws lambda wait function-active-v2 --function-name probe-py && echo "active" ||
  check "function-active-v2 waiter failed"
check "State Pending then Active, as AWS documents; LoggingConfig.LogGroup /aws/lambda/probe-py"
lam get-function-configuration --function-name probe-py \
  --query '{State:State,Arch:Architectures,Eph:EphemeralStorage,Logging:LoggingConfig,Rev:RevisionId,Tracing:TracingConfig}'

step "GetFunction: Code.Location (a URL to download the package), Tags, Concurrency"
lam get-function --function-name probe-py --query '{Code:Code,Tags:Tags,Concurrency:Concurrency}'
location="$(aws lambda get-function --function-name probe-py --query Code.Location --output text)"
echo "location: ${location:0:160}"
if curl -s --cacert "$EMULATOR_CA" -o "$tmp/download.zip" "$location"; then
  unzip -l "$tmp/download.zip" || check "Code.Location didn't serve a .zip"
  unzip -p "$tmp/download.zip" index.py | head -3
else
  check "Code.Location can't be fetched with curl"
fi

step "ListFunctions: which members it fills (AWS leaves out State), paging with MaxItems"
lam create-function --function-name probe-node --runtime nodejs22.x --handler index.handler \
  --role "$role" --zip-file "fileb://$tmp/node-esm.zip" --query State
lam create-function --function-name probe-cjs --runtime nodejs20.x --handler index.handler \
  --role "$role" --zip-file "fileb://$tmp/node-cjs.zip" --query State
for f in probe-node probe-cjs; do aws lambda wait function-active-v2 --function-name "$f"; done
lam list-functions --query 'Functions[].[FunctionName,Runtime,State,LastUpdateStatus,PackageType]'
lam list-functions --max-items 1 --query '{Names:Functions[].FunctionName,Next:NextToken}'
aws lambda list-functions --max-items 1 --no-paginate --output json 2>&1 |
  jq '{n: (.Functions | length), NextMarker}'
check "MaxItems 1 returns one function and a NextMarker"

step "Invoke (RequestResponse, LogType Tail): payload, log tail with START, END and REPORT"
invoke probe-py '{"hello":"world"}'
check "REPORT has Duration, Billed Duration, Memory Size, Max Memory Used"
check "env has AWS_REGION, AWS_LAMBDA_FUNCTION_NAME, AWS_LAMBDA_LOG_GROUP_NAME, credentials hidden"
check "whether an AWS_ENDPOINT_URL (or similar) points code back at the instance"

step "Invoke Node: an ES module (.mjs) and a CommonJS index.js (CDK asset code is CommonJS)"
invoke probe-node '{"n":1}'
invoke probe-cjs '{"n":2}'
check "whether CommonJS and require of the AWS SDK work; CDK's own provider functions need both"

step "Newer runtimes AWS's getting started uses: python3.14 and nodejs24.x"
lam create-function --function-name probe-py314 --runtime python3.14 --handler index.handler \
  --role "$role" --zip-file "fileb://$tmp/py-echo.zip" --query State
lam create-function --function-name probe-node24 --runtime nodejs24.x --handler index.handler \
  --role "$role" --zip-file "fileb://$tmp/node-esm.zip" --query State
sleep 3
invoke probe-py314 '{}' | tail -c 400
invoke probe-node24 '{}'
check "whether these invoke; the inline editor offers only python3.11-3.13 and nodejs20.x-22.x"

step "A handler that raises: FunctionError Unhandled, errorMessage, errorType, stackTrace"
lam create-function --function-name probe-fail --runtime python3.12 --handler index.handler \
  --role "$role" --zip-file "fileb://$tmp/py-fail.zip" --query State
aws lambda wait function-active-v2 --function-name probe-fail
invoke probe-fail '{"why":"test"}'

step "A handler past its timeout (2 s, sleeping 5): AWS answers a Task timed out error"
lam create-function --function-name probe-sleep --runtime python3.12 --handler index.handler \
  --role "$role" --zip-file "fileb://$tmp/py-sleep.zip" --timeout 2 --query State
aws lambda wait function-active-v2 --function-name probe-sleep
invoke probe-sleep '{"seconds":5}'
check "FunctionError Unhandled and \"Task timed out after 2.00 seconds\""

step "A handler calling S3 through boto3 (the person's code reaching other services)"
aws s3api create-bucket --bucket probe-lambda-bucket >/dev/null
lam create-function --function-name probe-boto3 --runtime python3.12 --handler index.handler \
  --role "$role" --zip-file "fileb://$tmp/py-boto3.zip" --query State
aws lambda wait function-active-v2 --function-name probe-boto3
invoke probe-boto3 '{}'
check "lists probe-lambda-bucket, so code inside a function reaches the same instance"

step "Invoke Event (asynchronous, 202) and DryRun (204)"
aws lambda invoke --function-name probe-py --invocation-type Event \
  --cli-binary-format raw-in-base64-out --payload '{"async":true}' "$tmp/async.json" --output json
aws lambda invoke --function-name probe-py --invocation-type DryRun "$tmp/dry.json" --output json
sleep 3

step "CloudWatch Logs: the log group and its streams after these invocations"
aws logs describe-log-streams --log-group-name /aws/lambda/probe-py \
  --order-by LastEventTime --descending --output json 2>&1 |
  jq '[.logStreams[]? | {logStreamName, lastEventTimestamp}]'
aws logs filter-log-events --log-group-name /aws/lambda/probe-py --output json 2>&1 |
  jq -r '.events[]?.message' | head -20
check "stream names as YYYY/MM/DD/[\$LATEST]<id>; the async invocation's lines are there too"

step "UpdateFunctionConfiguration: LastUpdateStatus InProgress, then Successful; RevisionId moves"
lam update-function-configuration --function-name probe-py --timeout 10 --memory-size 512 \
  --environment 'Variables={GREETING=changed,EXTRA=1}' --description "changed" \
  --ephemeral-storage Size=1024 --logging-config LogFormat=JSON \
  --query '{LastUpdateStatus:LastUpdateStatus,Rev:RevisionId}'
aws lambda wait function-updated-v2 --function-name probe-py && echo "updated"
lam get-function-configuration --function-name probe-py \
  --query '{Timeout:Timeout,Memory:MemorySize,Env:Environment,Eph:EphemeralStorage,Logging:LoggingConfig,Status:LastUpdateStatus,Rev:RevisionId}'
invoke probe-py '{"after":"update"}' | head -30
check "the new GREETING reaches the code; JSON log format changes the log lines"

step "UpdateFunctionCode with a new .zip, then GetFunction's CodeSha256 and CodeSize change"
before="$(aws lambda get-function-configuration --function-name probe-py --query CodeSha256 --output text)"
lam update-function-code --function-name probe-py --zip-file "fileb://$tmp/py-layer.zip" \
  --query '{LastUpdateStatus:LastUpdateStatus,CodeSize:CodeSize}'
aws lambda wait function-updated-v2 --function-name probe-py
after="$(aws lambda get-function-configuration --function-name probe-py --query CodeSha256 --output text)"
[ "$before" != "$after" ] && echo "CodeSha256 changed" || check "CodeSha256 unchanged"
lam update-function-code --function-name probe-py --zip-file "fileb://$tmp/py-echo.zip" \
  --query LastUpdateStatus
aws lambda wait function-updated-v2 --function-name probe-py

step "Layers: PublishLayerVersion, ListLayers, ListLayerVersions, GetLayerVersion, use it"
layer="$(aws lambda publish-layer-version --layer-name probe-layer \
  --zip-file "fileb://$tmp/layer.zip" --compatible-runtimes python3.12 \
  --query LayerVersionArn --output text)"
echo "layer: $layer"
lam list-layers --query 'Layers[].[LayerName,LatestMatchingVersion.Version]'
lam list-layer-versions --layer-name probe-layer --query 'LayerVersions[].[Version,LayerVersionArn]'
lam get-layer-version --layer-name probe-layer --version-number 1 --query '{Content:Content}'
lam create-function --function-name probe-uses-layer --runtime python3.12 --handler index.handler \
  --role "$role" --zip-file "fileb://$tmp/py-layer.zip" --layers "$layer" --query Layers
aws lambda wait function-active-v2 --function-name probe-uses-layer
invoke probe-uses-layer '{}'
check "the payload is \"from the layer\": the layer's python/ folder is on the path"

step "Versions and aliases: PublishVersion, ListVersionsByFunction, CreateAlias, weighted alias"
v1="$(aws lambda publish-version --function-name probe-py --description first \
  --query Version --output text)"
lam update-function-configuration --function-name probe-py \
  --environment 'Variables={GREETING=v2}' --query LastUpdateStatus
aws lambda wait function-updated-v2 --function-name probe-py
v2="$(aws lambda publish-version --function-name probe-py --description second \
  --query Version --output text)"
echo "versions: $v1 $v2"
lam list-versions-by-function --function-name probe-py --query 'Versions[].[Version,Description]'
lam create-alias --function-name probe-py --name live --function-version "$v1"
invoke probe-py '{}' --qualifier live | grep -E 'ExecutedVersion|custom' | head -5
lam update-alias --function-name probe-py --name live --function-version "$v2" \
  --routing-config "AdditionalVersionWeights={$v1=0.5}"
lam get-alias --function-name probe-py --name live
for i in 1 2 3 4 5 6; do
  aws lambda invoke --function-name probe-py --qualifier live --output json "$tmp/w.json" |
    jq -r .ExecutedVersion
done | sort | uniq -c
check "both versions answer through the weighted alias; ExecutedVersion names each"
lam list-aliases --function-name probe-py --query 'Aliases[].[Name,FunctionVersion,RoutingConfig]'

step "Resource policy: AddPermission for S3 and EventBridge, GetPolicy, RemovePermission"
lam add-permission --function-name probe-py --statement-id s3-invoke \
  --action lambda:InvokeFunction --principal s3.amazonaws.com \
  --source-arn arn:aws:s3:::probe-lambda-bucket --source-account "$account"
lam add-permission --function-name probe-py --statement-id events-invoke \
  --action lambda:InvokeFunction --principal events.amazonaws.com \
  --source-arn "arn:aws:events:$region:$account:rule/probe-rule"
aws lambda get-policy --function-name probe-py --query Policy --output text | jq .
lam remove-permission --function-name probe-py --statement-id events-invoke
aws lambda get-policy --function-name probe-py --query Policy --output text | jq '.Statement | length'

step "S3 notification to the function: put an object, then see the invocation in its logs"
aws s3api put-bucket-notification-configuration --bucket probe-lambda-bucket \
  --notification-configuration "{\"LambdaFunctionConfigurations\":[{\"LambdaFunctionArn\":\"arn:aws:lambda:$region:$account:function:probe-py\",\"Events\":[\"s3:ObjectCreated:*\"]}]}"
printf 'hi' | aws s3 cp - s3://probe-lambda-bucket/trigger.txt
sleep 4
aws logs filter-log-events --log-group-name /aws/lambda/probe-py --filter-pattern '"trigger.txt"' \
  --output json 2>&1 | jq -r '.events[]?.message' | head -3
check "an S3 event (Records[0].s3.object.key trigger.txt) reached the function"

step "SQS event source mapping: Creating, then Enabled; a message invokes the function"
queue="$(aws sqs create-queue --queue-name probe-lambda-queue --query QueueUrl --output text)"
queue_arn="$(aws sqs get-queue-attributes --queue-url "$queue" --attribute-names QueueArn \
  --query Attributes.QueueArn --output text)"
aws iam attach-role-policy --role-name probe-lambda-role \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaSQSQueueExecutionRole
uuid="$(aws lambda create-event-source-mapping --function-name probe-py \
  --event-source-arn "$queue_arn" --batch-size 5 --maximum-batching-window-in-seconds 1 \
  --filter-criteria '{"Filters":[{"Pattern":"{\"body\":{\"kind\":[\"probe\"]}}"}]}' \
  --query UUID --output text)"
lam get-event-source-mapping --uuid "$uuid" --query '{State:State,Batch:BatchSize,Filter:FilterCriteria}'
sleep 5
lam get-event-source-mapping --uuid "$uuid" --query '{State:State,Last:LastProcessingResult}'
aws sqs send-message --queue-url "$queue" --message-body '{"kind":"probe","n":1}' >/dev/null
aws sqs send-message --queue-url "$queue" --message-body '{"kind":"other","n":2}' >/dev/null
sleep 8
aws logs filter-log-events --log-group-name /aws/lambda/probe-py --filter-pattern '"eventSourceARN"' \
  --output json 2>&1 | jq -r '.events[]?.message' | head -3
aws sqs get-queue-attributes --queue-url "$queue" \
  --attribute-names ApproximateNumberOfMessages ApproximateNumberOfMessagesNotVisible
check "the probe message invoked the function; the filtered-out one was dropped, as on AWS"
lam list-event-source-mappings --function-name probe-py --query 'EventSourceMappings[].[UUID,State,EventSourceArn]'
lam update-event-source-mapping --uuid "$uuid" --no-enabled --query State
sleep 3
lam get-event-source-mapping --uuid "$uuid" --query State
check "Disabling, then Disabled"

step "Asynchronous invocation config: no retries, failures to an SQS queue (a destination)"
dlq="$(aws sqs create-queue --queue-name probe-lambda-failures --query QueueUrl --output text)"
dlq_arn="$(aws sqs get-queue-attributes --queue-url "$dlq" --attribute-names QueueArn \
  --query Attributes.QueueArn --output text)"
lam put-function-event-invoke-config --function-name probe-fail --maximum-retry-attempts 0 \
  --maximum-event-age-in-seconds 60 \
  --destination-config "{\"OnFailure\":{\"Destination\":\"$dlq_arn\"}}"
lam get-function-event-invoke-config --function-name probe-fail
aws lambda invoke --function-name probe-fail --invocation-type Event \
  --cli-binary-format raw-in-base64-out --payload '{"why":"async"}' "$tmp/af.json" --output json
sleep 8
aws sqs receive-message --queue-url "$dlq" --wait-time-seconds 5 --output json |
  jq -r '.Messages[0].Body // "no record"' | head -c 800
echo
check "an invocation record with requestPayload, responsePayload and condition RetriesExhausted"

step "Function URL: CreateFunctionUrlConfig (NONE), then call it with curl"
url_out="$(aws lambda create-function-url-config --function-name probe-py --auth-type NONE \
  --cors 'AllowOrigins=*' --output json 2>&1)"
echo "$url_out"
url="$(echo "$url_out" | jq -r .FunctionUrl 2>/dev/null)"
lam add-permission --function-name probe-py --statement-id url-public \
  --action lambda:InvokeFunctionUrl --principal '*' --function-url-auth-type NONE >/dev/null
[ -n "$url" ] && [ "$url" != null ] &&
  curl -s -i --cacert "$EMULATOR_CA" --max-time 15 "${url}path?x=1" -H 'content-type: application/json' \
    -d '{"from":"curl"}' | head -c 1200
echo
check "the URL's form (lambda-url.<region>.on.aws or the instance's own host) and whether it"
check "answers with the function's payload, the event in payload format 2.0"
lam get-function-url-config --function-name probe-py
lam list-function-url-configs --function-name probe-py --query 'FunctionUrlConfigs[].[FunctionUrl,AuthType]'
lam delete-function-url-config --function-name probe-py

step "Concurrency: reserved concurrency 0 throttles (AWS: TooManyRequestsException)"
lam put-function-concurrency --function-name probe-node --reserved-concurrent-executions 0
lam get-function-concurrency --function-name probe-node
invoke probe-node '{}' | head -5
lam delete-function-concurrency --function-name probe-node
check "Rate exceeded or TooManyRequestsException while 0, then normal"

step "Tags: TagResource, ListTags, UntagResource"
fn_arn="arn:aws:lambda:$region:$account:function:probe-py"
lam tag-resource --resource "$fn_arn" --tags owner=me
lam list-tags --resource "$fn_arn"
lam untag-resource --resource "$fn_arn" --tag-keys owner
lam list-tags --resource "$fn_arn"

step "A container image function: created, then invoked (runtimes.ts: can't be invoked)"
lam create-function --function-name probe-image --package-type Image \
  --code "ImageUri=$account.dkr.ecr.$region.amazonaws.com/nope:latest" --role "$role" \
  --query '{State:State,Reason:StateReason}'
sleep 3
lam get-function-configuration --function-name probe-image --query '{State:State,Reason:StateReason}'
invoke probe-image '{}' | head -5
check "the state it settles in, and the error Invoke gives, which the console should explain"

step "GetAccountSettings"
lam get-account-settings

step "DeleteFunction: then GetFunction answers ResourceNotFoundException; mappings and logs stay"
for f in probe-node probe-cjs probe-py314 probe-node24 probe-fail probe-sleep probe-boto3 \
  probe-uses-layer probe-image; do
  aws lambda delete-function --function-name "$f" 2>&1
done
lam delete-function --function-name probe-py
lam get-function --function-name probe-py
lam list-event-source-mappings --query 'EventSourceMappings[].[UUID,State,FunctionArn]'
aws logs describe-log-groups --log-group-name-prefix /aws/lambda/ --query 'logGroups[].logGroupName'
check "what happens to probe-py's event source mapping (AWS keeps it, pointing at nothing)"
lam delete-event-source-mapping --uuid "$uuid" --query State
lam delete-layer-version --layer-name probe-layer --version-number 1
lam list-layers --query 'Layers[].LayerName'
lam list-functions --query 'Functions[].FunctionName'
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** as now (Invoke with LogType Tail, the configuration and code calls).
- **Common:** FilterLogEvents on the function's log group, through CloudWatch Logs' Live tail.
- **Left out:** showing and editing the package's files (an engine method to download
  `Code.Location`, to be asked for), saved test events, the triggers list in full, the
  configuration in full, uploads. Next iterations.

### Workflows

- Test with what another service sends: start from an SQS, S3, SNS, EventBridge or HTTP API
  event, run it, and read duration, billed time, memory used and whether it was a cold start.
- Watch every invocation however it was triggered (S3, SQS, an API): the Logs tab follows the
  function's log group live.

### Layouts

A. **The function page's tabs, extended (recommended).** Test gains the templates and the
   report; a Logs tab after Test.

B. **A test events page** with saved events per function (AWS's shareable test events). Needs
   somewhere to keep them; the templates cover starting points.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term;
`@aws-sdk/client-lambda` was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/lambda/test-events.ts`: event templates (hello, SQS, S3, SNS, EventBridge, HTTP API
  2.0) for the instance's region and the function's account; the REPORT line read into numbers.
- `test-function.tsx`: Start from, and the invocation report. `function-page.tsx`: a Logs tab
  with CloudWatch Logs' `LiveTail` on the function's group.
- Tests: `test/lambda-test-events.test.ts`. Smoke: an SQS event run with its report, then the
  Logs tab's START line.

Left for the next iteration: the package's files viewed and edited (an engine method, asked
first); saved test events; every trigger in one list with links; the configuration in full;
uploads; function URLs with their permission.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
