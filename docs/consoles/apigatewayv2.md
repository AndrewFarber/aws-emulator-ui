# API Gateway console (`apigatewayv2`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Networking & Content Delivery · Custom console: HTTP APIs
(`/apigateway`: name, protocol, ID, endpoint, created; create an HTTP API with CORS origins and
the `$default` stage; delete) and an API's page (`/apigateway/$api`: details, routes,
integrations with each Lambda function's permission and Allow, stages, deployments and a curl
command per route, all on one page)

## Research

### Model

103 operations, 102 implemented (2026-12-18, `digest.ts apigatewayv2 --types ApiGatewayV2`).
The model binds no model resources; operations group by noun. The one not implemented is
`ListProductPages`, part of the developer portals, which no console here needs.

The service holds two kinds of API, told apart by `ProtocolType`: **HTTP** APIs, which this
console covers, and **WebSocket** APIs, which share the operations and add route responses,
integration responses, models and route selection expressions. REST APIs are a different
service (`apigateway`, API Gateway's first version) with its own catalog entry. A WebSocket
API's connections are managed through a third service, `apigatewaymanagementapi`
(`PostToConnection`, `GetConnection`, `DeleteConnection`; all three implemented).

The nouns that matter for an HTTP API:

- Api: `CreateApi`, `GetApi`, `GetApis`, `UpdateApi`, `DeleteApi`, `DeleteCorsConfiguration`.
  `CreateApi` also takes `Target` and `RouteKey`: a **quick create** that makes the API, an
  integration with that Lambda function or URL, the `$default` route (or the given route key)
  and an automatically deploying `$default` stage in one call. Other members a console would
  show: `CorsConfiguration` (six fields), `DisableExecuteApiEndpoint`, `IpAddressType`, `Tags`,
  `Version`.
- Route: `CreateRoute`, `GetRoute`, `GetRoutes`, `UpdateRoute`, `DeleteRoute`. A route carries
  its `RouteKey`, `Target` (`integrations/<id>`), `AuthorizationType` (`NONE`, `JWT`,
  `AWS_IAM`, `CUSTOM`), `AuthorizerId`, `AuthorizationScopes` and `RequestParameters`.
- Integration: `CreateIntegration`, `GetIntegration`, `GetIntegrations`, `UpdateIntegration`,
  `DeleteIntegration`. Beyond type, URI, method and payload format version: `IntegrationSubtype`
  (AWS service integrations such as `SQS-SendMessage`, `EventBridge-PutEvents`,
  `StepFunctions-StartExecution`), `CredentialsArn`, `RequestParameters` and
  `ResponseParameters` (parameter mapping), `TimeoutInMillis`, `ConnectionType` and
  `ConnectionId` (a VPC link), `TlsConfig`, `Description`.
- Stage: `CreateStage`, `GetStage`, `GetStages`, `UpdateStage`, `DeleteStage`,
  `DeleteAccessLogSettings`, `DeleteRouteSettings`. A stage carries `AutoDeploy`,
  `DeploymentId`, `StageVariables`, `AccessLogSettings` (a log group's ARN and a format),
  `DefaultRouteSettings` and `RouteSettings` (throttling, detailed metrics),
  `LastDeploymentStatusMessage`, `ApiGatewayManaged` (true for a quick create's stage) and
  `Tags`.
- Deployment: `CreateDeployment`, `GetDeployment`, `GetDeployments`, `UpdateDeployment`,
  `DeleteDeployment`. Each has `DeploymentStatus` (`PENDING`, `FAILED`, `DEPLOYED`),
  `DeploymentStatusMessage` and `AutoDeployed`.
- Authorizer: `CreateAuthorizer`, `GetAuthorizer`, `GetAuthorizers`, `UpdateAuthorizer`,
  `DeleteAuthorizer`, `ResetAuthorizersCache`. `JWT` (identity source, issuer, audience) or
  `REQUEST` (a Lambda function, payload format, simple responses, cache TTL).
- OpenAPI: `ExportApi` (OAS 3.0, JSON or YAML, optionally with API Gateway's extensions, for a
  stage or the latest state; its output is a blob, not a stream, so a call can carry it),
  `ImportApi` and `ReimportApi` (an OpenAPI 3.0 body; `FailOnWarnings`, `Basepath`).
- Tags: `GetTags`, `TagResource`, `UntagResource`, by the API's or stage's ARN.
- Custom domains: `DomainName` (an ACM certificate), `ApiMapping` (a domain path to an API's
  stage), `RoutingRule` (new: rules on a domain that send requests to APIs by path or header).
- VPC links: `VpcLink`, for private integrations to a load balancer or Cloud Map.
- WebSocket only: `RouteResponse`, `IntegrationResponse`, `Model`, `GetModelTemplate`,
  `DeleteRouteRequestParameter`.
- Developer portals (new): `Portal`, `PortalProduct`, `PortalProductSharingPolicy`,
  `ProductPage`, `ProductRestEndpointPage`; 33 operations about publishing REST APIs to a
  portal, outside an HTTP API console.

Resource types: all 15 `AWS::ApiGatewayV2::*` types are created: `Api`,
`ApiGatewayManagedOverrides`, `ApiMapping`, `Authorizer`, `Deployment`, `DomainName`,
`Integration`, `IntegrationResponse`, `Model`, `PortalProduct`, `Route`, `RouteResponse`,
`RoutingRule`, `Stage`, `VpcLink`. "Created" means CloudFormation names them in its
provisioner, not that the stack resources behave as on AWS (ontology rule 3).

### Console before iteration 2

Two pages, from the first API Gateway pass (no notes were kept then):

- **HTTP APIs** (`/apigateway`): every API of either protocol, sorted by name, with name (a
  link to its page), protocol badge, API ID, endpoint, created, and a delete button per row.
  Create HTTP API: a name, a description, CORS (on with a list of origins; methods and headers
  are always `*`) and "Create the `$default` stage" (auto-deploying).
- **An API** (`/apigateway/$api`): the name, protocol badge and Delete, then five sections on
  one scrolling page:
  - Details: ID, endpoint, description, CORS (origins, methods, headers) and created.
  - Routes: route key, integration (as "Lambda my-fn" or "HTTP https://…") and authorization
    type; add, edit (method, path, integration) and delete.
  - Integrations: add a Lambda function (a proxy with payload format 2.0, optionally adding the
    `lambda:InvokeFunction` permission for the API) or a URL (an HTTP proxy for `ANY`, format
    1.0); delete.
  - Stages: name, invoke URL, deploys automatically or on deploy, the deployment it serves,
    last updated; create (name, auto-deploy), Deploy for a stage that doesn't deploy itself,
    delete.
  - Deployments: ID, status, automatic or not, created, description, newest first.
  - Try it with curl: one `curl -k` command per route at a chosen stage. The app sends nothing
    to the API itself, by design: the renderer reaches the instance only through calls.

  A WebSocket API's page shows its details and an alert sending the person to the catalog's
  generic console.

The smoke test creates `smoke-api`, adds `smoke-fn` as an integration, routes `GET /hello` to it
and waits for its curl command; `src/frontend/test/apigateway-map.test.ts` covers the mapping,
invoke URLs and curl commands. Nothing here was probed this session.

What's missing or awkward, against the use cases below:

- **Calling the API:** the only way is copying a curl command into a terminal. The page can't
  send a request, fill a path parameter (`/items/{id}` is pasted as is), add a body, headers or
  a query, or show the status, headers and body that came back. curl's `-k` turns off
  certificate checks, where `--cacert` with the instance's CA would keep them.
- **When a call fails:** nothing explains a 500 or 404: no check of the Lambda function's
  permission for an integration a stack made, no link to the function's Lambda console or its
  log group, no access logs, no `LastDeploymentStatusMessage` beyond the stage row's data (it's
  mapped, not shown).
- **Authorization:** no authorizers at all. The route table shows `JWT` or `CUSTOM` but not
  which authorizer or scopes, and a route can't be given one. JWT with a Cognito user pool is
  the CDK's common pairing (`HttpJwtAuthorizer`, `HttpUserPoolAuthorizer`).
- **Editing what exists:** no `UpdateApi` (CORS, description, after creation), no
  `UpdateIntegration` (URI, timeout, payload format), no `UpdateStage` (auto-deploy, stage
  variables, access logs, throttling). CORS at creation can't set credentials, exposed headers,
  max age, or methods and headers other than `*`.
- **Integrations:** only Lambda and URL; no AWS service integrations (SQS, EventBridge, Step
  Functions) with their parameter mapping, which the CDK's `HttpSqsIntegration` and
  `HttpStepFunctionsIntegration` create; integration details (timeout, subtype, mapping,
  credentials) aren't shown, so one a stack made can't be read here.
- **Reading routes:** a flat list sorted by key; no grouping by path, no hint of which route a
  request would match (greedy `{proxy+}`, `ANY`, `$default`), and the integration isn't a link
  to the Lambda function.
- **OpenAPI:** no export (to hand the API to a frontend or an HTTP client) and no import or
  reimport (to seed an API from a file).
- **Quick create:** creating an API for one function takes four steps (API, integration,
  route, stage) where `CreateApi` with `Target` takes one.
- **Copying:** the endpoint, invoke URLs, IDs and ARNs have no copy buttons.
- **Layout:** everything is one long page; with many routes, stages and deployments sit far
  below. Deployments can't be deleted, and a stage can't be pointed at an older deployment.
- **WebSocket APIs:** listed on a page titled HTTP APIs, then only described; their routes,
  stages and `wss://` URL aren't shown, and nothing posts to a connection.
- **Tags, custom domains, VPC links:** none (rare locally; see Usage).

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, the developer guide, and what the CDK's constructs create. AWS's
code library page for API Gateway V2 came back empty when fetched, so its examples weren't read
(and GitHub access to `awsdocs/aws-doc-sdk-examples` is refused here).

Code search counts. TypeScript counts are for files naming both the command and
`client-apigatewayv2`, since REST APIs' client has commands of the same names (`CreateStage`,
`CreateDeployment`, `CreateAuthorizer`, `CreateDomainName`):

| Operation or construct | TypeScript |
| --- | --- |
| `HttpApi(` with `aws-apigatewayv2` (CDK) | 2,956 |
| `HttpLambdaIntegration` (CDK) | 2,604 |
| `PostToConnectionCommand` (WebSocket, management API) | 1,024 |
| `WebSocketApi(` with `aws-apigatewayv2` (CDK) | 579 |
| `HttpJwtAuthorizer` (CDK) | 460 |
| GetApis | 122 |
| CreateApi | 118 |
| CreateIntegration | 112 |
| CreateRoute | 109 |
| CreateStage | 107 |
| GetRoutes | 96 |
| DeleteApi | 87 |
| GetStages | 74 |
| CreateAuthorizer | 73 |
| GetIntegrations | 72 |
| GetApi | 59 |
| UpdateStage | 52 |
| CreateDeployment | 47 |
| UpdateApi | 35 |
| CreateDomainName | 26 |
| CreateApiMapping | 23 |
| ImportApi | 22 |
| `HttpUrlIntegration` (CDK) | 110 |
| ExportApi | 6 |

Counts are GitHub's estimates, with forks, vendored code and tests. The SDK counts are small
next to the CDK's: people mostly deploy HTTP APIs with the CDK, SAM or Serverless and rarely
call the management API from code, so the SDK numbers rank operations within themselves only.
Python searches (`"apigatewayv2"` with `create_route(`, `get_apis(`, `create_integration(`)
all came back near 550, which looks like the quoted parenthesis being ignored; they aren't used.

- **The developer guide:** every HTTP API needs at least one route, integration, stage and
  deployment; the console's create flow is Add integration, name, Review and create; the CLI's
  quick create (`create-api --target`) makes the integration, `$default` route and an
  auto-deploying `$default` stage. Lambda's permission must be added by hand outside the
  console.
  [http-api-develop](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop.html),
  [troubleshooting](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-troubleshooting-lambda.html)
- **The CDK** (read from its README): `HttpApi` makes the API and, by default, a `$default`
  stage; `defaultIntegration` makes a `$default` route; `corsPreflight` sets CORS; `addRoutes`
  makes a route per method; `HttpStage` named stages with `autoDeploy`; `DomainName` with an ACM
  certificate and API mappings; `WebSocketApi` with `$connect`, `$disconnect` and `$default`
  routes, and stages whose `url` is `wss://` and `callbackUrl` is the management endpoint. The
  integrations module offers Lambda, URL, ALB and NLB (VPC link), SQS (send, receive, delete,
  purge) and Step Functions (start, start-sync, stop); the authorizers module JWT, Lambda and
  Cognito user pool authorizers. That `HttpLambdaIntegration` adds a Lambda permission per
  route, and its payload format defaults to 2.0, is (unverified).
  [apigatewayv2](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_apigatewayv2-readme.html),
  [integrations](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_apigatewayv2_integrations-readme.html)

Tiers:

- **Core:** GetApis, GetApi, CreateApi (with quick create), DeleteApi; GetRoutes, CreateRoute;
  GetIntegrations, CreateIntegration; GetStages, CreateStage. The top of the SDK counts, the
  guide's minimum API, and what every CDK `HttpApi` makes. Not an operation, but as core:
  sending a request to a route at a stage, which is why the API exists.
- **Common:** UpdateRoute, DeleteRoute, UpdateIntegration, DeleteIntegration (editing what's
  there); GetDeployments, CreateDeployment (stages that don't deploy themselves);
  UpdateStage (access logs, stage variables, auto-deploy; 52 in code), DeleteStage;
  UpdateApi and DeleteCorsConfiguration (CORS for a local frontend); the authorizers
  (`CreateAuthorizer` 73, `HttpJwtAuthorizer` 460); ExportApi, ImportApi, ReimportApi (OpenAPI
  for clients and for seeding); for WebSocket APIs, routes and stages, and PostToConnection
  (1,024, the most used of all, in apps that push to clients).
- **Rare or production-only:** custom domains (`DomainName`, `ApiMapping`, `RoutingRule`; need
  ACM and DNS, and locally the execute-api endpoint does), VPC links and private integrations
  (a load balancer in a VPC), route settings (throttling, detailed metrics),
  `ResetAuthorizersCache`, `GetDeployment`, `UpdateDeployment`, `DeleteDeployment`, tags,
  the WebSocket-only route responses, integration responses and models, and the developer
  portals (33 operations for publishing REST APIs).

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack or their code made, and how to call it: the API, its routes with the
   function or URL each sends to, the authorizer on each, and each stage's invoke URL to copy.
2. Call a route and see what came back: method, path with its parameters filled, query,
   headers and body, then the status, headers and body; repeat after a change.
3. Find out why a call failed: a 500 from a missing Lambda permission or a bad response
   format, a 404 from a route or stage that doesn't match, a 401 or 403 from an authorizer,
   a missing CORS header; read the function's logs and the stage's access log.
4. Wire a function to a route by hand (seed): an API for one function in one step, or a route
   and integration added to an API a stack made, to try something before writing it in CDK.
5. Get CORS right for a frontend on `http://localhost:3000`: set origins, methods, headers and
   credentials, and see the preflight's answer.
6. Test authorization: a JWT authorizer for a Cognito user pool on the same instance, a route
   with scopes, and a call with and without a token from that pool.
7. Check that a change is live: whether the stage deploys itself, which deployment it serves,
   and deploy now.
8. Hand the API on as OpenAPI (to a frontend, Postman or a code generator), or seed one from an
   OpenAPI file.
9. Reset: delete routes, integrations or whole APIs made by hand (an API a stack made belongs to
   its stack, so deleting it there is a different act).
10. WebSocket APIs: see their routes and `wss://` URL, and push a message to a connection.

### How AWS presents it

Researched 2026-12-18 from the API Gateway developer guide; items marked (unverified) come from
general knowledge of the console, not from a page read. The web search budget ran out at the
start of this session, so only pages fetched directly were read.

- **Create:** under HTTP API choose Build, Add integration (a Lambda function or an HTTP
  endpoint), a name, then Review and create; the console sets payload format 2.0 by default and
  adds the Lambda permission itself, which the CLI, CloudFormation and SDKs don't.
  [http-api-develop](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop.html),
  [lambda](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html),
  [troubleshooting](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-troubleshooting-lambda.html)
- **An API's navigation:** Develop (Routes, Authorization, Integrations, CORS, Reimport,
  Export), Deploy (Stages), Monitor (Metrics, Logging), Protect (Throttling) (unverified as a
  set; Authorization and Monitor > Logging are confirmed below).
- **Routes:** routes shown as a tree of paths with a method under each; choosing one shows its
  integration and authorization (unverified). The guide gives the matching order: a full match,
  then a greedy `{proxy+}` match, then `$default`; otherwise `{"message":"Not Found"}`.
  [routes](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-routes.html)
- **Authorization:** Manage authorizers, Create, JWT with identity source, issuer and audience;
  then on the Authorization page choose a route's method, pick the authorizer and Attach
  authorizer, with scopes on the route.
  [jwt](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html)
- **Integrations:** two tabs, "Attach integrations to routes" and "Manage integrations"
  (unverified). Types: Lambda proxy, HTTP proxy, AWS service (subtypes with parameter
  mapping and a credentials role) and private (VPC link).
  [integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations.html),
  [aws-services](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-aws-services.html),
  [parameter mapping](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-parameter-mapping.html)
- **CORS:** six fields (origins, methods, headers, expose headers, max age, credentials), each
  list entered a value at a time with Add; API Gateway answers preflights itself and ignores the
  integration's CORS headers.
  [cors](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-cors.html)
- **Stages:** `$default` serves the API's root; auto-deploy releases each change; a deployment
  is a snapshot.
  [stages](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-stages.html)
- **Logging:** Monitor > Logging, choose a stage, Edit, turn on access logging with a log
  group's ARN and a format (CLF, JSON, XML or CSV presets). The troubleshooting page's advice
  for a 500 is to add `$context.integrationErrorMessage` to the format.
  [logging](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-logging.html)
- **OpenAPI:** import an OpenAPI 3.0 file (warnings, errors and ignored parts reported);
  Export from the Develop menu (unverified for the console).
  [open-api](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-open-api.html)
- **Testing:** the console has no test console for HTTP APIs, unlike REST APIs' Test tab
  (unverified); the guide's examples call the API with curl.

### How others present it

- **Azure API Management:** the APIs list; an API opens to Design (operations, request and
  response, policies), Settings (the web service URL, suffix) and **Test**: choose an
  operation, fill query parameters and headers, Send, and read the response in place, with the
  subscription key filled in. Worth taking: sending a request from the console, operation by
  operation.
  [import-and-publish](https://learn.microsoft.com/azure/api-management/import-and-publish)
- **Google Cloud API Gateway:** an API is a container of API configs (each an uploaded OpenAPI
  spec) deployed to gateways; an API's page has Details and Configs tabs. Worth taking: the
  OpenAPI document as a first-class thing to see and replace.
  [creating-api](https://docs.cloud.google.com/api-gateway/docs/creating-api)
- **LocalStack's resource browser:** lists API Gateway v1 and v2 APIs with a detail page,
  create, edit and delete, and tabs for a REST API's resources, stages, authorizers and the
  rest; invoking is left to curl, with documented invoke URL forms
  (`<id>.execute-api.localhost…` and `/_aws/execute-api/<id>/…`). Worth taking: tabs per kind
  of thing; nothing for testing.
  [apigateway](https://docs.localstack.cloud/aws/services/apigateway/)
- **SAM CLI (`sam local start-api`):** prints each mounted route on start
  (`Mounting HelloWorldFunction at http://127.0.0.1:3000/hello [GET]`), and people call it with
  curl or a browser. Worth taking: the route list as method, full URL and function, in one line
  each.
  [start-api](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/using-sam-cli-local-start-api.html)
- **HTTP clients (Postman, Insomnia, Bruno):** import an OpenAPI document as a collection, then
  send requests with saved headers and environments (unverified; no page read).

Not confirmed from docs: AWS's routes tree and integrations tabs, Azure's request trace, GCP's
list columns, LocalStack's v2 detail fields.

Ideas ranked for a person running the emulator locally:

1. Send a request from the console: pick a route and a stage, fill its path parameters, query,
   headers and body, Send, and see status, headers, body (formatted JSON) and time, keeping the
   curl command (with `--cacert`, not `-k`) to copy (Azure's Test; AWS has none for HTTP APIs).
   It needs a new engine method, since the app reaches the instance only through calls: an HTTPS
   request to that instance's own API endpoint and nowhere else. A security decision to ask.
2. Explain a failed call: for each Lambda integration, check the function's policy for an
   `apigateway.amazonaws.com` statement covering the API (Lambda's `GetPolicy`) and offer to
   add it, as AWS's console does; link the function to its Lambda page and its log group; show
   a stage's `LastDeploymentStatusMessage` (AWS's troubleshooting page).
3. Routes as SAM prints them: method, full invoke URL, then the function's name (a link) or URL,
   the authorizer and scopes, grouped by path, with "which route matches this path" (the guide's
   matching order) (SAM, AWS's routes tree).
4. Authorizers: list, create JWT with the issuer and audience filled from a Cognito user pool
   and app client on the instance, or a Lambda authorizer; attach to routes with scopes
   (AWS's Authorization page). Pairs with idea 1 by sending a token in the request.
5. Edit the API: every CORS field, description, disabling the default endpoint (`UpdateApi`,
   `DeleteCorsConfiguration`), and see the preflight's headers through idea 1 (AWS's CORS page).
6. Stage settings: auto-deploy, stage variables, access logs to a log group with the format
   presets and `$context.integrationErrorMessage`, linking to the log group's page in the
   CloudWatch Logs console; point a stage at an older deployment (AWS's Logging page).
7. OpenAPI: export as YAML or JSON with or without API Gateway's extensions, to copy or save;
   import a file as a new API or reimport over one (AWS, GCP's configs).
8. Integrations in full: read and edit timeout, payload format, method and parameter mapping;
   add AWS service integrations (SQS `SendMessage`, EventBridge `PutEvents`, Step Functions
   `StartExecution`) with a role, since locally they connect consoles the person already watches
   (AWS's AWS service integrations page; the CDK's SQS and Step Functions integrations).
9. Quick create from a Lambda function in one step (`CreateApi` with `Target`) (AWS's CLI).
10. Tabs instead of one long page: Routes, Integrations, Authorizers, Stages, Deployments,
    Settings (AWS's navigation, LocalStack).
11. WebSocket APIs: routes, stages and the `wss://` and callback URLs, and posting a message to
    a connection through `apigatewaymanagementapi` (the CDK's `WebSocketStage`).
12. Copy buttons for the endpoint, invoke URLs, API ID and the execute-api ARN.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- Quick create makes a `$default` route, an AWS_PROXY integration (format 2.0) and an
  auto-deploying `$default` stage. **Each API has an endpoint of its own**,
  `https://127.0.0.1:<port>`.
- **The function's resource policy is enforced: before AddPermission, a call answers 500**
  `Internal Server Error`, as on AWS; after it, 200.
- Routing as AWS: path parameters, greedy paths with format 1.0, query strings, HTTP proxy
  integrations, `$default`; a stage without auto-deploy serves only what was deployed; stage
  variables reach the event.
- CORS preflights and responses carry the configured headers, none for an origin not listed.
- A JWT authorizer with a Cognito issuer on AWS's host is refused (it fetches the issuer); a
  Lambda REQUEST authorizer answers 401, 403 and 200 with its context. Access logs write one
  line per call; throttling settings are accepted.
- ExportApi works; ImportApi of that export was refused (`Unable to determine OAS version`).
  An SQS-SendMessage integration reached SQS as its role, which IAM refused (AccessDenied).

The dev shell has no python3 or zip, so the probe's packages were written by a small Node
script (stored entries, `node:zlib`'s CRC-32) in place of the Python block; the rest ran as
written. `unzip` is missing too, so the downloaded package wasn't listed.

What the probe should look for, from the model and AWS's docs:

- `CreateApi`: `ApiEndpoint`'s form (the smoke test says 1.0.1296 serves APIs at the
  instance's root, where 1.0.1046 used `/_aws/execute-api/<id>`), and with two APIs at the root,
  how a request reaches the right one (a Host name, a header?); this decides how idea 1 builds
  URLs. CORS's six fields and tags kept.
- Quick create (`Target`): the integration (`AWS_PROXY`, format 2.0), the `$default` route and
  an auto-deploying `$default` stage with `ApiGatewayManaged`.
- Lambda permission: whether a call without `AddPermission` answers 500 as on AWS or is let
  through; this decides whether idea 2 is worth building.
- Routing: a full match, a path parameter (`pathParameters` in the event), a greedy
  `{proxy+}`, `$default`, and `{"message":"Not Found"}` for no match; query strings passed on.
- Payload format 1.0 against 2.0: the event's `version`, `routeKey`, `rawPath`,
  `multiValueHeaders`; a 2.0 function returning plain JSON becoming a 200.
- HTTP proxy to a URL (the instance's own health endpoint, so the probe needs no network).
- Stages: an auto-deploying stage gets an `AutoDeployed` deployment after each change; a stage
  that doesn't deploy itself answers 404 until `CreateDeployment`; `LastDeploymentStatusMessage`;
  invoke URLs with and without the stage name; stage variables reaching the event.
- CORS: a preflight answered without an `OPTIONS` route, the allow headers on a normal call
  with `Origin`, and none after `DeleteCorsConfiguration`.
- Authorizers: a route with a JWT authorizer answers 401 without a token and with a bad one;
  a Lambda `REQUEST` authorizer with simple responses allows and denies by a header.
- Access logs: `UpdateStage` with a log group, then whether lines appear in CloudWatch Logs.
- Throttling in `DefaultRouteSettings`: whether a burst gets 429.
- `ExportApi` as YAML with extensions; `ImportApi` of that file making the same routes;
  `ReimportApi`.
- An AWS service integration (`SQS-SendMessage`) delivering the body to a queue.
- Paging: `GetApis` with `MaxResults` 1 and `NextToken`.
- Tags by the API's ARN.
- Deleting: an integration a route still uses, a deployment a stage serves (refused on AWS
  (unverified)), then routes, stages and APIs; `GetApi` on a deleted API answers
  `NotFoundException`.
- A WebSocket API: its `wss://` endpoint, `$connect` route and stage.

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes API Gateway v2 (HTTP APIs) on a throwaway emulator: the core and
# common operations in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-apigatewayv2.sh
# Needs jq, curl and python3 (to zip the Lambda functions).
set -uo pipefail

tmp="$(mktemp -d)"
v2() { aws apigatewayv2 "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
# Sends a request to the API and prints the status line, headers and body.
invoke() { curl -s -i --cacert "$EMULATOR_CA" --max-time 20 "$@" 2>&1 | head -c 2000; echo; }

region="$(aws configure get region || echo us-east-1)"
account="$(aws sts get-caller-identity --query Account --output text)"

step "Two Lambda functions: one echoes its event, one authorizes by a header"
python3 -I - "$tmp" <<'EOF'
import os, sys, zipfile
d = sys.argv[1]
echo = '''import json
def handler(event, context):
    ctx = event.get("requestContext", {})
    return {"statusCode": 200, "headers": {"content-type": "application/json"},
            "body": json.dumps({"version": event.get("version"),
                                "routeKey": event.get("routeKey") or ctx.get("routeKey"),
                                "rawPath": event.get("rawPath") or event.get("path"),
                                "pathParameters": event.get("pathParameters"),
                                "query": event.get("queryStringParameters"),
                                "stage": ctx.get("stage"),
                                "stageVariables": event.get("stageVariables"),
                                "authorizer": ctx.get("authorizer"),
                                "multiValueHeaders": "multiValueHeaders" in event})}
'''
authz = '''def handler(event, context):
    return {"isAuthorized": event.get("headers", {}).get("x-probe") == "let-me-in"}
'''
for name, code in (("echo", echo), ("authz", authz)):
    with zipfile.ZipFile(os.path.join(d, name + ".zip"), "w") as z:
        z.writestr("index.py", code)
EOF
role="$(aws iam create-role --role-name probe-apigw-fn \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":["lambda.amazonaws.com","apigateway.amazonaws.com"]},"Action":"sts:AssumeRole"}]}' \
  --query Role.Arn --output text)"
fn="$(aws lambda create-function --function-name probe-echo --runtime python3.12 \
  --handler index.handler --role "$role" --zip-file "fileb://$tmp/echo.zip" \
  --query FunctionArn --output text)"
authz_fn="$(aws lambda create-function --function-name probe-authz --runtime python3.12 \
  --handler index.handler --role "$role" --zip-file "fileb://$tmp/authz.zip" \
  --query FunctionArn --output text)"
sleep 3

step "Quick create: CreateApi with Target makes an integration, \$default route and stage"
quick="$(aws apigatewayv2 create-api --name probe-quick --protocol-type HTTP --target "$fn" --output json)"
echo "$quick" | jq '{ApiId, ApiEndpoint}'
quick_id="$(echo "$quick" | jq -r .ApiId)"
quick_endpoint="$(echo "$quick" | jq -r .ApiEndpoint)"
v2 get-routes --api-id "$quick_id" --query 'Items[].[RouteKey,Target,ApiGatewayManaged]'
v2 get-integrations --api-id "$quick_id" --query 'Items[].[IntegrationType,PayloadFormatVersion,IntegrationUri]'
v2 get-stages --api-id "$quick_id" --query 'Items[].[StageName,AutoDeploy,ApiGatewayManaged,DeploymentId]'
check "a \$default route, an AWS_PROXY integration with format 2.0, an auto-deploying \$default stage"

step "Call it before any Lambda permission (AWS: 500 Internal Server Error)"
invoke "$quick_endpoint/anything"
check "500 as on AWS, or 200 (the emulator doesn't check the function's policy)"

step "CreateApi with CORS and tags; GetApi; GetApis paging"
api_json="$(aws apigatewayv2 create-api --name probe-api --protocol-type HTTP \
  --description 'Probe API' --tags env=probe --output json \
  --cors-configuration 'AllowOrigins=http://localhost:3000,AllowMethods=GET,POST,AllowHeaders=content-type,authorization,ExposeHeaders=x-request-id,MaxAge=300,AllowCredentials=true')"
api="$(echo "$api_json" | jq -r .ApiId)"
endpoint="$(echo "$api_json" | jq -r .ApiEndpoint)"
echo "$api_json" | jq '{ApiId, ApiEndpoint, CorsConfiguration, Tags, DisableExecuteApiEndpoint}'
check "ApiEndpoint's form; how two APIs at one root are told apart"
v2 get-api --api-id "$api" --query '{Name:Name,Description:Description,Cors:CorsConfiguration}'
aws apigatewayv2 get-apis --max-results 1 --output json | jq '{n: (.Items | length), NextToken}'
check "one API and a NextToken at MaxResults 1 of 2"

step "Lambda permission for the API, as the CLI must add it"
aws lambda add-permission --function-name probe-echo --statement-id "apigw-$api" \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:$region:$account:$api/*" --output json | jq -r .Statement
aws lambda add-permission --function-name probe-echo --statement-id "apigw-$quick_id" \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:$region:$account:$quick_id/*" >/dev/null 2>&1
aws lambda add-permission --function-name probe-authz --statement-id "apigw-authz-$api" \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:$region:$account:$api/*" >/dev/null 2>&1
invoke "$quick_endpoint/anything"

step "Integrations: Lambda with formats 2.0 and 1.0, and an HTTP proxy"
int2="$(aws apigatewayv2 create-integration --api-id "$api" --integration-type AWS_PROXY \
  --integration-uri "$fn" --payload-format-version 2.0 --timeout-in-millis 10000 \
  --query IntegrationId --output text)"
int1="$(aws apigatewayv2 create-integration --api-id "$api" --integration-type AWS_PROXY \
  --integration-uri "$fn" --payload-format-version 1.0 --query IntegrationId --output text)"
inthttp="$(aws apigatewayv2 create-integration --api-id "$api" --integration-type HTTP_PROXY \
  --integration-method GET --integration-uri "$EMULATOR_ENDPOINT/__admin/health" \
  --payload-format-version 1.0 --query IntegrationId --output text)"
v2 get-integrations --api-id "$api" \
  --query 'Items[].[IntegrationId,IntegrationType,PayloadFormatVersion,IntegrationMethod,TimeoutInMillis]'
v2 update-integration --api-id "$api" --integration-id "$int2" --timeout-in-millis 15000 \
  --description 'echo, format 2.0' --query '[TimeoutInMillis,Description]'
v2 get-integration --api-id "$api" --integration-id "$int2" --query '[TimeoutInMillis,Description]'

step "Routes: a full match, a path parameter, a greedy path, an HTTP proxy, \$default"
mk_route() { aws apigatewayv2 create-route --api-id "$api" --route-key "$1" --target "integrations/$2" --query RouteId --output text; }
r_hello="$(mk_route 'GET /hello' "$int2")"
r_item="$(mk_route 'GET /items/{id}' "$int2")"
mk_route 'ANY /v1/{proxy+}' "$int1" >/dev/null
mk_route 'GET /health' "$inthttp" >/dev/null
mk_route '$default' "$int2" >/dev/null
v2 get-routes --api-id "$api" --query 'Items[].[RouteKey,Target,AuthorizationType]'
v2 get-route --api-id "$api" --route-id "$r_hello" --query '[RouteKey,Target]'
v2 update-route --api-id "$api" --route-id "$r_hello" --route-key 'GET /hi' --query RouteKey
v2 update-route --api-id "$api" --route-id "$r_hello" --route-key 'GET /hello' --query RouteKey

step "Calls before any stage (AWS: Not Found)"
invoke "$endpoint/hello"

step "\$default stage that deploys itself; GetDeployments"
v2 create-stage --api-id "$api" --stage-name '$default' --auto-deploy \
  --query '[StageName,AutoDeploy,DeploymentId]'
sleep 3
v2 get-stage --api-id "$api" --stage-name '$default' \
  --query '[DeploymentId,LastDeploymentStatusMessage,LastUpdatedDate]'
v2 get-deployments --api-id "$api" --query 'Items[].[DeploymentId,DeploymentStatus,AutoDeployed]'
check "an AutoDeployed deployment in DEPLOYED, and the stage serving it"

step "Routing at the \$default stage"
invoke "$endpoint/hello"
invoke "$endpoint/items/42?color=blue"
check "pathParameters {id: 42}, query {color: blue}, routeKey GET /items/{id}, version 2.0"
invoke -X POST "$endpoint/v1/a/b" -d '{"x":1}'
check "ANY /v1/{proxy+}, version 1.0, multiValueHeaders true"
invoke "$endpoint/health"
check "the instance's health answer, through the HTTP proxy"
invoke "$endpoint/nope/at/all"
check "\$default route answers"

step "A named stage that doesn't deploy itself, with stage variables"
v2 create-stage --api-id "$api" --stage-name dev --stage-variables greeting=hello \
  --query '[StageName,AutoDeploy,DeploymentId,StageVariables]'
invoke "$endpoint/dev/hello"
check "404 Not Found until a deployment"
dep="$(aws apigatewayv2 create-deployment --api-id "$api" --stage-name dev \
  --description first --query DeploymentId --output text)"
v2 get-deployment --api-id "$api" --deployment-id "$dep" \
  --query '[DeploymentStatus,DeploymentStatusMessage,Description,AutoDeployed]'
v2 get-stage --api-id "$api" --stage-name dev --query '[DeploymentId,LastDeploymentStatusMessage]'
invoke "$endpoint/dev/hello"
check "stage dev, stageVariables {greeting: hello}"
mk_route 'GET /later' "$int2" >/dev/null
invoke "$endpoint/dev/later"
check "dev doesn't serve GET /later until the next deployment; \$default does"
invoke "$endpoint/later"

step "CORS: a preflight with no OPTIONS route, and a call with an Origin"
invoke -X OPTIONS "$endpoint/hello" -H 'Origin: http://localhost:3000' \
  -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type'
check "access-control-allow-origin, -methods, -headers, -credentials, max-age"
invoke "$endpoint/hello" -H 'Origin: http://localhost:3000'
check "access-control-allow-origin and expose-headers on a normal call"
invoke "$endpoint/hello" -H 'Origin: https://evil.example'
check "no allow-origin for an origin not listed"
v2 update-api --api-id "$api" --cors-configuration 'AllowOrigins=*' --query CorsConfiguration
v2 delete-cors-configuration --api-id "$api"
v2 get-api --api-id "$api" --query CorsConfiguration
invoke -X OPTIONS "$endpoint/hello" -H 'Origin: http://localhost:3000' \
  -H 'Access-Control-Request-Method: GET'
check "no CORS headers once deleted; the OPTIONS goes to \$default"

step "JWT authorizer on GET /items/{id}"
jwt="$(aws apigatewayv2 create-authorizer --api-id "$api" --name probe-jwt \
  --authorizer-type JWT --identity-source '$request.header.Authorization' \
  --jwt-configuration "Audience=probe-client,Issuer=https://cognito-idp.$region.amazonaws.com/${region}_probe" \
  --query AuthorizerId --output text)"
v2 get-authorizers --api-id "$api" --query 'Items[].[Name,AuthorizerType,IdentitySource,JwtConfiguration]'
v2 update-route --api-id "$api" --route-id "$r_item" --authorization-type JWT \
  --authorizer-id "$jwt" --authorization-scopes probe/read \
  --query '[AuthorizationType,AuthorizerId,AuthorizationScopes]'
sleep 2
invoke "$endpoint/items/1"
check "401 Unauthorized without a token"
invoke "$endpoint/items/1" -H 'Authorization: Bearer not.a.jwt'
check "401 with a bad token"

step "Lambda REQUEST authorizer with simple responses on GET /hello"
req="$(aws apigatewayv2 create-authorizer --api-id "$api" --name probe-lambda \
  --authorizer-type REQUEST --authorizer-uri \
  "arn:aws:apigateway:$region:lambda:path/2015-03-31/functions/$authz_fn/invocations" \
  --identity-source '$request.header.x-probe' --authorizer-payload-format-version 2.0 \
  --enable-simple-responses --authorizer-result-ttl-in-seconds 0 \
  --query AuthorizerId --output text)"
v2 update-route --api-id "$api" --route-id "$r_hello" --authorization-type CUSTOM \
  --authorizer-id "$req" --query '[AuthorizationType,AuthorizerId]'
sleep 2
invoke "$endpoint/hello"
check "401 without the identity source header"
invoke "$endpoint/hello" -H 'x-probe: nope'
check "403 Forbidden when the function says no"
invoke "$endpoint/hello" -H 'x-probe: let-me-in'
check "200, with requestContext.authorizer.lambda in the event"

step "Access logs to CloudWatch Logs"
aws logs create-log-group --log-group-name /probe/apigw-access
group_arn="arn:aws:logs:$region:$account:log-group:/probe/apigw-access"
v2 update-stage --api-id "$api" --stage-name '$default' --access-log-settings \
  "{\"DestinationArn\":\"$group_arn\",\"Format\":\"\$context.requestId \$context.routeKey \$context.status \$context.integrationErrorMessage\"}" \
  --query AccessLogSettings
invoke "$endpoint/items/9" -H 'Authorization: Bearer x' >/dev/null
invoke "$endpoint/nope" >/dev/null
sleep 5
aws logs filter-log-events --log-group-name /probe/apigw-access --query 'events[].message' --output json
check "one line per call, in the format"

step "Throttling in DefaultRouteSettings"
v2 update-stage --api-id "$api" --stage-name '$default' \
  --default-route-settings ThrottlingBurstLimit=1,ThrottlingRateLimit=1 --query DefaultRouteSettings
for _ in 1 2 3 4 5; do curl -s -o /dev/null -w '%{http_code} ' --cacert "$EMULATOR_CA" "$endpoint/nope"; done; echo
check "some 429s"
v2 delete-route-settings --api-id "$api" --stage-name '$default' --route-key '$default'
v2 delete-access-log-settings --api-id "$api" --stage-name '$default'

step "ExportApi as YAML with extensions; ImportApi; ReimportApi"
aws apigatewayv2 export-api --api-id "$api" --specification OAS30 --output-type YAML \
  --include-extensions "$tmp/export.yaml" && head -40 "$tmp/export.yaml"
check "paths, x-amazon-apigateway-integration per operation, the authorizers, CORS (none now)"
imported="$(aws apigatewayv2 import-api --body "file://$tmp/export.yaml" --output json)"
echo "$imported" | jq '{ApiId, Name, Warnings}'
imp_id="$(echo "$imported" | jq -r .ApiId)"
v2 get-routes --api-id "$imp_id" --query 'Items[].RouteKey'
check "the same route keys as probe-api"
v2 reimport-api --api-id "$imp_id" --body "file://$tmp/export.yaml" --query '[ApiId,Name]'

step "An AWS service integration: SQS-SendMessage on POST /send"
queue="$(aws sqs create-queue --queue-name probe-apigw --query QueueUrl --output text)"
intsqs="$(aws apigatewayv2 create-integration --api-id "$api" --integration-type AWS_PROXY \
  --integration-subtype SQS-SendMessage --payload-format-version 1.0 --credentials-arn "$role" \
  --request-parameters "{\"QueueUrl\":\"$queue\",\"MessageBody\":\"\$request.body\"}" \
  --query IntegrationId --output text)"
mk_route 'POST /send' "$intsqs" >/dev/null
sleep 2
invoke -X POST "$endpoint/send" -H 'content-type: application/json' -d '{"order":42}'
aws sqs receive-message --queue-url "$queue" --wait-time-seconds 2 --query 'Messages[].Body'
check "the body arrives in the queue"

step "Tags by the API's ARN"
api_arn="arn:aws:apigateway:$region::/apis/$api"
v2 get-tags --resource-arn "$api_arn"
v2 tag-resource --resource-arn "$api_arn" --tags team=x
v2 untag-resource --resource-arn "$api_arn" --tag-keys env
v2 get-tags --resource-arn "$api_arn"

step "A WebSocket API: endpoint, \$connect route, stage"
ws="$(aws apigatewayv2 create-api --name probe-ws --protocol-type WEBSOCKET \
  --route-selection-expression '$request.body.action' --output json)"
echo "$ws" | jq '{ApiId, ApiEndpoint, RouteSelectionExpression}'
ws_id="$(echo "$ws" | jq -r .ApiId)"
wsint="$(aws apigatewayv2 create-integration --api-id "$ws_id" --integration-type AWS_PROXY \
  --integration-uri "arn:aws:apigateway:$region:lambda:path/2015-03-31/functions/$fn/invocations" \
  --query IntegrationId --output text)"
aws apigatewayv2 create-route --api-id "$ws_id" --route-key '$connect' --target "integrations/$wsint" --query RouteKey
v2 create-stage --api-id "$ws_id" --stage-name dev --auto-deploy --query StageName
check "a wss:// endpoint; connecting needs a WebSocket client, which this probe leaves out"

step "Deleting: an integration a route uses, a deployment a stage serves, then everything"
v2 delete-integration --api-id "$api" --integration-id "$int1"
check "refused while ANY /v1/{proxy+} uses it (ConflictException?)"
v2 delete-deployment --api-id "$api" --deployment-id "$dep"
check "refused while stage dev serves it?"
v2 delete-route --api-id "$api" --route-id "$r_item"
v2 delete-authorizer --api-id "$api" --authorizer-id "$jwt"
v2 delete-stage --api-id "$api" --stage-name dev
invoke "$endpoint/dev/hello"
for id in "$api" "$quick_id" "$imp_id" "$ws_id"; do v2 delete-api --api-id "$id"; done
v2 get-api --api-id "$api"
check "NotFoundException"
v2 get-apis --query 'Items[].Name'
aws lambda delete-function --function-name probe-echo
aws lambda delete-function --function-name probe-authz
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** as now (APIs, routes, integrations, stages, deployments).
- **Common:** Lambda's GetPolicy, to check each Lambda integration's permission; AddPermission
  (already used when an integration is added) to fix one.
- **Left out:** sending a request from the app (an engine method, a security decision to ask),
  authorizers, CORS editing, stage logging, OpenAPI, service integrations. Next iterations.

### Workflows

- Explain a 500: each Lambda integration says whether its function lets this API invoke it,
  and Allow adds the statement; the function links to its page.

### Layouts

A. **A Permission column in Integrations (recommended),** where the function already is.

B. **A troubleshooting panel** on the API page listing every problem found. One check so far;
   a column says it where it applies.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term;
`@aws-sdk/client-apigatewayv2` and `@aws-sdk/client-lambda` were already dev dependencies.

## Build

Built 2026-12-19, layout A.

- `features/apigateway/invoke-permission.ts`: the function in an integration's URI, and whether
  a policy allows API Gateway to invoke it for this API (principal, action, Deny, SourceArn
  wildcards).
- `api/apigateway`: `invokeAllowed` (GetPolicy; no policy means not allowed) and
  `allowInvoke`, their hooks. `integrations-section.tsx`: the Permission column with Allow and
  the function linked.
- Tests: `test/apigateway-invoke-permission.test.ts`. Smoke: the integration shows Allowed.

Left for the next iteration: sending a request from the app (asked first); authorizers with
Cognito filled in; CORS and stage logging edited; OpenAPI export; routes as SAM prints them.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
