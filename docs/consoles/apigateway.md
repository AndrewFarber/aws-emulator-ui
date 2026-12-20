# API Gateway REST console (`apigateway`)

Status: done (iteration 1)
Release: 1.0.1296 · Category: Networking & Content Delivery · Custom console: REST APIs
(`/apigateway-rest/apis`), an API's page (`/apigateway-rest/apis/$api`: Resources, Stages) and
API keys (`/apigateway-rest/keys`). HTTP APIs (`apigatewayv2`) have their own console.

## Research

### Model

124 operations, all implemented (REST JSON, API 2015-07-09). The model binds no model
resources; everything hangs off a REST API's ID: resources (a tree of path parts), methods on
them, each with an integration and responses, deployments, stages.

The nouns that matter for a console:

- RestApi: `CreateRestApi`, `GetRestApis`, `GetRestApi`, `DeleteRestApi`, `ImportRestApi`,
  `PutRestApi`, `GetExport`
- Resource: `GetResources` (with `embed=methods`), `CreateResource`, `DeleteResource`
- Method and integration: `PutMethod`, `GetMethod`, `PutIntegration` (AWS_PROXY, AWS, HTTP,
  HTTP_PROXY, MOCK), method and integration responses; `TestInvokeMethod` (a real call of one
  method, no deployment needed, with an execution log)
- Deployment and Stage: `CreateDeployment` (optionally making a stage), `GetDeployments`,
  `GetStages`, `CreateStage`, `UpdateStage` (variables, settings), `DeleteStage`
- API keys and usage plans: `CreateApiKey`, `GetApiKeys` (`includeValues`), `CreateUsagePlan`,
  `CreateUsagePlanKey`, `GetUsagePlans`
- Rare here: authorizers, models, request validators, domain names, base path mappings, VPC
  links, client certificates, documentation, the account's CloudWatch role, SDK generation

Resource types: `AWS::ApiGateway::RestApi`, `Resource`, `Method`, `Deployment`, `Stage`,
`ApiKey`, `UsagePlan`, `UsagePlanKey`, `Authorizer`, `Account` and others, all created.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-19):
GitHub code search counts (`"<Op>Command" "client-api-gateway" language:TypeScript`) and what
the CDK's constructs create.

| Operation | Hits | Operation | Hits |
| --- | --- | --- | --- |
| GetRestApis | 152 | CreateApiKey | 63 |
| GetResources | 110 | CreateUsagePlanKey | 57 |
| CreateRestApi | 96 | GetAuthorizers | 44 |
| GetStages | 84 | GetApiKeys | 43 |
| CreateDeployment | 81 | GetUsagePlans | 31 |
| CreateResource | 72 | GetExport | 27 |
| PutMethod | 69 | GetDomainNames | 26 |
| PutIntegration | 65 | TestInvokeMethod, ImportRestApi | 25, 25 |
| | | FlushStageCache | 9 |

- **The CDK**
  ([aws_apigateway](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_apigateway-readme.html)):
  `LambdaRestApi` (a `{proxy+}` resource with `ANY` to one function) and `RestApi` with
  `addResource`/`addMethod`; `LambdaIntegration` adds an `AWS::Lambda::Permission` per method;
  a Deployment and a `prod` stage by default, the URL as an output; API keys and usage plans;
  token, request and Cognito authorizers; `defaultCorsPreflightOptions` adds an `OPTIONS` MOCK
  method on each resource; `SpecRestApi` from OpenAPI. The CloudWatch role (`AWS::ApiGateway::Account`)
  is off in new apps. No custom resource.

Tiers:

- **Core:** GetRestApis, GetResources, GetStages, GetDeployments, TestInvokeMethod (calling a
  method), CreateDeployment
- **Common:** API keys and usage plans, GetExport, DeleteRestApi, ImportRestApi, the Lambda
  permission behind a method, stage variables
- **Rare or production-only:** building methods and integrations by hand (a stack or an OpenAPI
  file does it), authorizers, models, validators, domains, VPC links, caching, SDK generation

### Use cases

Most frequent first, for a person running the emulator locally:

1. See what a stack's API has: its resource tree, each method and what it integrates with.
2. Call a method with a path, query, headers and body, and see the status, headers, body and the
   execution log; copy it as curl against a stage.
3. Find why a method answers 500: the Lambda function's permission for API Gateway.
4. See its stages, their invoke URLs and the deployment each serves; deploy the API again.
5. Get an API key's value to send with `x-api-key`.
6. Export the API as OpenAPI; import one to try it.

### How AWS presents it

Research agent, 2026-12-19 (the method-execution page came back empty; its panes are
unverified):

- APIs list; an API's **Resources** tree with methods under each path; a method page with
  Method request, Integration request, Integration response, Method response and **Test** (path,
  query strings, headers, body; status, latency, response headers and body, and Logs)
  ([test](https://docs.aws.amazon.com/apigateway/latest/developerguide/how-to-test-method.html)).
- **Deploy API** into a new or existing stage; a stage's **Invoke URL** with copy; stage
  settings, logs and tracing, stage variables
  ([stages](https://docs.aws.amazon.com/apigateway/latest/developerguide/stages.html)).
- **API keys** and **Usage plans**, with keys added to plans
  ([keys](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-setup-api-keys.html));
  **Export** from a stage as OpenAPI 3 or Swagger 2
  ([export](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-export-api.html)).

### How others present it

- **LocalStack** ([docs](https://docs.localstack.cloud/aws/services/apigateway/)): invoke URLs as
  `<id>.execute-api.localhost.localstack.cloud:4566/<stage>/…` and
  `localhost:4566/_aws/execute-api/<id>/<stage>/…`; a resource browser.
- **SAM `local start-api`**: each request interleaved with its function's log lines.
- **Postman** and **Bruno**: a request builder, copy as curl, environments.
- **Azure API Management** test console: operations with parameters filled in, a trace of each
  stage of the request.
- Worth taking: a resource tree with method badges; per method, its integration with a link to
  the function and its permission; a request builder with path parameters as fields, answered
  by TestInvokeMethod with its log; copy as curl against a stage.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below; its Lambda package is written by a small Node
script, since the dev shell has no zip). Results:

- **APIs, resources, methods and integrations** are created and read as AWS does;
  `GetResources --embed methods` gives each resource's methods with their integrations.
- **TestInvokeMethod works without a deployment**, returning status, body, headers, latency and
  an execution log; **it enforces the Lambda permission**: 500 "Internal server error" until
  `AddPermission` for `apigateway.amazonaws.com`, then the function's answer. MOCK integrations
  answer with their response templates. The proxy event has the path, resource, path parameters,
  query and method (`stage` empty in a test).
- **Deployments and stages** as AWS: `CreateDeployment --stage-name`, stages from an earlier
  deployment, stage variables updated by patch.
- **A stage answers at `/_aws/execute-api/<id>/<stage>/<path>`**, and at the instance's root
  (`/<stage>/<path>`) and with the Host `<id>.execute-api.<region>.amazonaws.com`; the old
  `/restapis/<id>/<stage>/_user_request_/` form is 501, and `<id>.execute-api.localhost` is 404.
- **API keys** come back with their values (`includeValues`); usage plans keep their stages and
  throttles.
- **Export** to OpenAPI 3 and **import** from OpenAPI (a MOCK `/ping`) work; DeleteRestApi too.

The probe script and the zip writer, to run again on a new release (they need `jq`):

```sh
#!/usr/bin/env bash
# Probes API Gateway REST APIs on a throwaway emulator: the core and common
# operations in a realistic order, and where the instance serves a stage.
# Needs fn.zip (a Node handler, made by mkzip.mjs) beside it. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-apigateway.sh
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
ag() { aws apigateway "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
get() { curl -sk -o /tmp/ag-body -w '%{http_code}' "$@"; printf ' %s\n' "$(head -c 300 /tmp/ag-body)"; }

step "A Lambda function to integrate"
aws iam create-role --role-name probe-l --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
fn="$(aws lambda create-function --function-name probe-api --runtime nodejs22.x --handler index.handler \
  --role arn:aws:iam::000000000000:role/probe-l --zip-file "fileb://$here/fn/fn.zip" --query FunctionArn --output text 2>&1)"
echo "$fn"; sleep 2

step "CreateRestApi, GetResources (the root), resources /items and /items/{id}"
api="$(aws apigateway create-rest-api --name probe-rest --endpoint-configuration types=REGIONAL --query id --output text)"
echo "api: $api"
root="$(aws apigateway get-resources --rest-api-id "$api" --query 'items[0].id' --output text)"
items="$(aws apigateway create-resource --rest-api-id "$api" --parent-id "$root" --path-part items --query id --output text)"
item="$(aws apigateway create-resource --rest-api-id "$api" --parent-id "$items" --path-part '{id}' --query id --output text)"
ag get-resources --rest-api-id "$api" | jq -c '[.items[] | {path, id, methods: (.resourceMethods // {} | keys)}]'

step "Methods: GET /items (Lambda proxy), GET /items/{id} (Lambda proxy), POST /items (MOCK), OPTIONS (MOCK)"
uri="arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/$fn/invocations"
for r in "$items" "$item"; do
  aws apigateway put-method --rest-api-id "$api" --resource-id "$r" --http-method GET --authorization-type NONE >/dev/null
  aws apigateway put-integration --rest-api-id "$api" --resource-id "$r" --http-method GET --type AWS_PROXY --integration-http-method POST --uri "$uri" >/dev/null
done
aws apigateway put-method --rest-api-id "$api" --resource-id "$items" --http-method POST --authorization-type NONE --api-key-required >/dev/null
aws apigateway put-integration --rest-api-id "$api" --resource-id "$items" --http-method POST --type MOCK --request-templates '{"application/json":"{\"statusCode\": 201}"}' >/dev/null
aws apigateway put-method-response --rest-api-id "$api" --resource-id "$items" --http-method POST --status-code 201 >/dev/null
aws apigateway put-integration-response --rest-api-id "$api" --resource-id "$items" --http-method POST --status-code 201 --response-templates '{"application/json":"{\"created\": true}"}' >/dev/null
ag get-method --rest-api-id "$api" --resource-id "$item" --http-method GET | jq -c '{httpMethod, authorizationType, apiKeyRequired, integration: (.methodIntegration | {type, uri, httpMethod})}'
ag get-resources --rest-api-id "$api" --embed methods | jq -c '[.items[] | {path, methods: (.resourceMethods // {} | to_entries | map({(.key): .value.methodIntegration.type}) | add)}]'

step "TestInvokeMethod without a deployment: before and after a Lambda permission"
ag test-invoke-method --rest-api-id "$api" --resource-id "$item" --http-method GET --path-with-query-string '/items/42?x=1' | jq -c '{status, body, latency, log: (.log | .[0:200])}'
aws lambda add-permission --function-name probe-api --statement-id apigw --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:us-east-1:000000000000:$api/*" >/dev/null
ag test-invoke-method --rest-api-id "$api" --resource-id "$item" --http-method GET --path-with-query-string '/items/42?x=1' | jq -c '{status, body}'
ag test-invoke-method --rest-api-id "$api" --resource-id "$items" --http-method POST --body '{}' | jq -c '{status, body}'

step "CreateDeployment with a stage; GetStages; GetDeployments"
ag create-deployment --rest-api-id "$api" --stage-name dev --description first | jq -c '{id, description}'
ag get-stages --rest-api-id "$api" | jq -c '[.item[] | {stageName, deploymentId, cacheClusterEnabled, variables, tracingEnabled}]'
ag get-deployments --rest-api-id "$api" | jq -c '[.items[] | {id, description, createdDate}]'
ag get-stage --rest-api-id "$api" --stage-name dev | jq -c '{stageName, deploymentId, methodSettings}'

step "Where is a stage served? Try each URL form"
ep="$EMULATOR_ENDPOINT"
printf 'root /dev/items/42: '; get "$ep/dev/items/42?x=1"
printf '/restapis/<id>/dev/_user_request_/items/42: '; get "$ep/restapis/$api/dev/_user_request_/items/42?x=1"
printf '/_aws/execute-api/<id>/dev/items/42: '; get "$ep/_aws/execute-api/$api/dev/items/42?x=1"
printf 'Host <id>.execute-api.localhost /dev/items/42: '; get -H "Host: $api.execute-api.localhost" "$ep/dev/items/42?x=1"
printf 'Host <id>.execute-api.us-east-1.amazonaws.com: '; get -H "Host: $api.execute-api.us-east-1.amazonaws.com" "$ep/dev/items/42?x=1"

step "API keys and usage plans: POST /items needs a key"
key="$(aws apigateway create-api-key --name probe-key --enabled --query id --output text)"
keyval="$(aws apigateway get-api-key --api-key "$key" --include-value --query value --output text)"
plan="$(aws apigateway create-usage-plan --name probe-plan --api-stages apiId=$api,stage=dev --throttle burstLimit=10,rateLimit=5 --query id --output text)"
aws apigateway create-usage-plan-key --usage-plan-id "$plan" --key-id "$key" --key-type API_KEY >/dev/null
ag get-api-keys --include-values | jq -c '[.items[] | {name, enabled, v: (.value | length)}]'
ag get-usage-plans | jq -c '[.items[] | {name, apiStages, throttle}]'
echo "KEYVAL=$keyval API=$api" > /tmp/ag-ids

step "Redeploy after a change; a second stage from an old deployment; stage variables"
d1="$(aws apigateway get-deployments --rest-api-id "$api" --query 'items[0].id' --output text)"
ag create-stage --rest-api-id "$api" --stage-name old --deployment-id "$d1" --variables color=blue | jq -c '{stageName, variables}'
ag update-stage --rest-api-id "$api" --stage-name dev --patch-operations op=replace,path=/variables/color,value=green | jq -c '.variables'

step "GetExport OpenAPI 3"
aws apigateway get-export --rest-api-id "$api" --stage-name dev --export-type oas30 --accepts application/json /tmp/ag-export.json >/dev/null 2>&1 && jq -c '{openapi, paths: (.paths | keys)}' /tmp/ag-export.json || echo "export failed"

step "Authorizers, tags, account"
ag get-authorizers --rest-api-id "$api" | jq -c .
ag get-account | jq -c . | head -c 300; echo

step "ImportRestApi from OpenAPI with a MOCK"
cat > /tmp/ag-oas.json <<'JSON'
{"openapi":"3.0.1","info":{"title":"probe-imported","version":"1"},"paths":{"/ping":{"get":{"responses":{"200":{"description":"ok"}},"x-amazon-apigateway-integration":{"type":"mock","requestTemplates":{"application/json":"{\"statusCode\": 200}"},"responses":{"default":{"statusCode":"200","responseTemplates":{"application/json":"{\"pong\": true}"}}}}}}}}
JSON
imp="$(aws apigateway import-rest-api --body fileb:///tmp/ag-oas.json --query id --output text 2>&1)"
echo "imported: $imp"
ag get-resources --rest-api-id "$imp" | jq -c '[.items[].path]'

step "DeleteRestApi"
ag delete-rest-api --rest-api-id "$imp" | head -2
ag get-rest-apis | jq -c '[.items[] | {name, id, endpointConfiguration}]'
```

`fn/index.mjs`, the function the probe integrates:

```js
export const handler = async (event) => ({
  statusCode: 200,
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ path: event.path, resource: event.resource, id: event.pathParameters?.id ?? null, q: event.queryStringParameters, method: event.httpMethod, stage: event.requestContext?.stage }),
})
```

`mkzip.mjs`, which writes `fn/fn.zip` (`node mkzip.mjs fn/fn.zip index.mjs=fn/index.mjs`):

```js
// Writes a .zip of stored (uncompressed) entries: node mkzip.mjs out.zip name=path ...
import { readFileSync, writeFileSync } from "node:fs"
import { crc32 } from "node:zlib"
const [out, ...entries] = process.argv.slice(2)
const locals = []
const centrals = []
let offset = 0
for (const entry of entries) {
  const [name, path] = entry.split("=")
  const data = readFileSync(path)
  const nameBytes = Buffer.from(name)
  const crc = crc32(data)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6)
  central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42)
  locals.push(local, nameBytes, data)
  centrals.push(central, nameBytes)
  offset += 30 + nameBytes.length + data.length
}
const centralSize = centrals.reduce((n, b) => n + b.length, 0)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10)
end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16)
writeFileSync(out, Buffer.concat([...locals, ...centrals, end]))
```

## Plan

### Operations

- **Core:** GetRestApis (REST APIs), GetResources with methods (Resources), TestInvokeMethod
  (Test a method), GetStages and GetDeployments (Stages), CreateDeployment (Deploy).
- **Common:** Lambda's GetPolicy and AddPermission (a method's permission and Allow, through the
  HTTP API console's calls), GetApiKeys with values, GetUsagePlans, CreateApiKey,
  CreateUsagePlanKey (API keys), GetExport (Export), ImportRestApi (Import OpenAPI),
  DeleteRestApi.
- **Left out:** building resources, methods and integrations by hand (an OpenAPI import or a
  stack does it); authorizers, models, validators, domains, VPC links, caching, stage
  settings.

### Workflows

- What an API has: its page opens on Resources, the paths as a tree with method badges; a
  method shows its integration (type, function, URI), whether it needs an API key, and for a
  Lambda its permission, with Allow.
- Call a method: path parameters as fields, query string, headers, body; Test sends it through
  TestInvokeMethod and shows status, latency, headers, body and the log; Copy as curl targets a
  stage's invoke URL.
- Stages: each with its invoke URL (copy), the deployment it serves and its date, variables;
  Deploy to a stage, new or existing.
- API keys: keys with their values (copy), their usage plans; create one and add it to a plan.
- Export a stage as OpenAPI 3 JSON (copy); Import an OpenAPI file's text as a new API.

### Layouts

A. **REST APIs, an API's page with Resources and Stages tabs, and an API keys page
   (recommended).** Like the HTTP API console: a list, a page with sections, dialogs.

   ```
   API Gateway REST > REST APIs > shop
   shop  qj5umjfpzp ⧉                            [Deploy] [Export] [Delete API]
   [Resources] [Stages]
   /                          GET /items/{id}   AWS_PROXY → probe-api   permission ✓
   /items      GET POST       id [42]  ?[x=1]  Headers [ ]  Body [ ]
   /items/{id} GET            [Test]  [Copy as curl ▾ dev]
                              200 · 6 ms  {"path":"/items/42",…}   Log ▸
   ```

B. **A method page of its own**, like AWS's method execution. One more route for each method;
   the tree and the test fit on one page.

C. **A single page with everything** (resources, stages, keys). Too long for stacks with many
   resources.

Size of A: 2 plain `.ts` files (map, requests) with tests, 7 pages, tabs and dialogs, the client
and hooks.

### Decision

Layout A, Claude's call (delegated, 2026-12-19). No new term or rule.
`@aws-sdk/client-api-gateway` was approved by Andrew on 2026-12-19, pinned to 3.1184.0. The
folders and routes are `apigateway-rest`, since `apigateway` already holds the HTTP API console.

## Build

Built 2026-12-19, layout A.

- `src/engine`: `@aws-sdk/client-api-gateway` 3.1184.0 as a dev dependency (types only), the
  `APIGateway` namespace in `src/sdk.ts`.
- `api/apigateway-rest/map.ts`: APIs, resources as a tree in path order with their methods
  (usual verbs first) and integrations, stages, deployments, keys, usage plans, a test's
  answer. `requests.ts`: a resource's path parameters (greedy ones keep their slashes), the
  path filled in, the query read, a stage's URL under `/_aws/execute-api`, a curl
  command; headers are read by `src/lib/headers.ts`, shared with the ELB console's route
  tester. `client.ts`, `queries.ts`: the calls (every page, by `position`) and hooks; the
  Lambda permission through the HTTP API console's `invokeAllowed` and `allowInvoke`.
- `features/apigateway-rest/`: `rest-apis-page.tsx` (Import OpenAPI with a mock starter),
  `rest-api-page.tsx` (Deploy, Export, Delete), `rest-api-tabs.ts`, `resources-tab.tsx`
  (the tree, a method's integration and permission with Allow, the test form with its
  response and log, Copy as curl), `stages-tab.tsx`, `api-keys-page.tsx`. Routes in
  `router.tsx`, the entry in `service-views.ts` (Networking & Content Delivery,
  `WebhookIcon`).
- Tests: `test/apigateway-rest.test.ts`. Smoke: the starter imported; `GET /hello/{name}`
  called with its parameter filled in, answering 200 from its mock (VTL included); deployed to
  `dev`, whose invoke URL shows; an API key created.

Left for the next iteration: building resources and methods by hand; authorizers; stage
settings and variables edited; a usage plan created; a call to a stage's URL itself (the
renderer can't reach the network, so it would need an engine method).

## Iterations

None yet.
