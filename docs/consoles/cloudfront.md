# CloudFront console (`cloudfront`)

Status: done (iteration 2)
Release: 1.0.1325 (researched and probed on 1.0.1296) · Category: Networking & Content Delivery ·
Custom console: Distributions (`/cloudfront/distributions`: ID, domain name, origins, status,
state, comment; create with one S3 or custom origin, delete) and a distribution's page
(`/cloudfront/distributions/$distribution`: details with copy buttons, enable or disable, web
ACL, origins, cache behaviors with the default behavior's functions, a path to try with the
behavior serving it and curl lines, invalidations with Invalidate everything, the configuration
as JSON); Functions (`/cloudfront/functions`: name, runtime, stages, status, last modified;
create, delete) and a function's page (`/cloudfront/functions/$name`: details, both stages, the
distributions that use it, Test and Code tabs, publish, delete)

## Research

### Model

167 operations, 158 implemented (digest.ts, release 1.0.1325, restXml, API 2020-05-31). The
model binds no model resources. Not implemented: `AssociateAlias`, `DeleteAnycastIpList`,
`ListConflictingAliases`, `ListDistributionsByAnycastIpListId`, `UpdateDomainAssociation`,
`DeleteStreamingDistribution`, `UpdateStreamingDistribution`, `GetStreamingDistributionConfig`,
`CreateStreamingDistributionWithTags`. None is one a console here needs: aliases, Anycast IP
lists and RTMP streaming distributions (deprecated) are production concerns.

The nouns that matter for a console:

- Distribution: `ListDistributions`, `GetDistribution`, `GetDistributionConfig` (with the ETag
  every update and delete must name as `IfMatch`), `CreateDistribution`,
  `CreateDistributionWithTags`, `UpdateDistribution` (the whole configuration, replaced),
  `DeleteDistribution` (only once disabled and deployed), `CopyDistribution` and
  `UpdateDistributionWithStagingConfig` (staging distributions, rare)
- Invalidation: `CreateInvalidation`, `GetInvalidation` (the paths), `ListInvalidations`
- Function: `ListFunctions` (by stage), `DescribeFunction`, `GetFunction` (the code),
  `CreateFunction`, `UpdateFunction`, `TestFunction`, `PublishFunction`, `DeleteFunction`
- Policies a behavior names by ID: `CachePolicy`, `OriginRequestPolicy`,
  `ResponseHeadersPolicy` (each List, Get, Create, Update, Delete; `ListCachePolicies` and the
  others take `Type` managed or custom)
- OriginAccessControl (List, Get, Create, Update, Delete): what the CDK's
  `S3BucketOrigin.withOriginAccessControl` creates
- Reverse lookups: `ListDistributionsByCachePolicyId`, `…ByOriginRequestPolicyId`,
  `…ByResponseHeadersPolicyId`, `…ByKeyGroup`, `…ByWebACLId`, `…ByRealtimeLogConfig`,
  `…ByVpcOriginId`: which distributions use a policy or a web ACL. There is no lookup by
  function: "which behaviors run this function" means reading every distribution's
  configuration.
- Tags: `TagResource`, `UntagResource`, `ListTagsForResource`
- KeyValueStore's control plane (`CreateKeyValueStore`, `DescribeKeyValueStore`,
  `ListKeyValueStores`, `UpdateKeyValueStore`, `DeleteKeyValueStore`) is in this model; its keys
  are the separate service `cloudfrontkeyvaluestore`, researched in its own notes. The consoles
  meet where a function names a store (`FunctionConfig.KeyValueStoreAssociations`).
- Production-only nouns, all implemented but rare here: KeyGroup and PublicKey (signed URLs),
  FieldLevelEncryption, RealtimeLogConfig, MonitoringSubscription, ContinuousDeploymentPolicy,
  VpcOrigin, TrustStore, ConnectionGroup, ConnectionFunction, DistributionTenant (multi-tenant
  SaaS), AnycastIpList, CloudFrontOriginAccessIdentity (legacy, replaced by OAC),
  ResourcePolicy, `VerifyDnsConfiguration`, `GetManagedCertificateDetails`.

Resource types: all 16 the release recognises are created: `Distribution`, `Function`,
`KeyValueStore`, `CachePolicy`, `OriginRequestPolicy`, `ResponseHeadersPolicy`,
`OriginAccessControl`, `CloudFrontOriginAccessIdentity`, `KeyGroup`, `PublicKey`,
`RealtimeLogConfig`, `MonitoringSubscription`, `VpcOrigin`, `TrustStore`, `ConnectionGroup`,
`ConnectionFunction` (each `AWS::CloudFront::…`). Not recognised, so not created:
`AWS::CloudFront::ContinuousDeploymentPolicy`, `AWS::CloudFront::DistributionTenant`,
`AWS::CloudFront::AnycastIpList`, `AWS::CloudFront::StreamingDistribution`.

### Console before iteration 2

Two pages and their detail pages, 11 files in `features/cloudfront/` and the function half of
`features/cloudfront-functions/` (that folder also holds the KeyValueStore pages, listed under
the `cloudfrontkeyvaluestore` service), with calls in `api/cloudfront/` and
`api/cloudfront-functions/`.

- **Distributions** (`/cloudfront/distributions`): ID (a link), domain name, origin domains,
  status, enabled or disabled, comment, and a delete button per row. Polls while a
  distribution is `InProgress`. **Create distribution** makes an enabled distribution with one
  origin: an S3 bucket picked from the instance (with an origin access control named after the
  bucket, created if missing, and optionally a bucket policy letting the distribution read it)
  or a custom domain; default root object, viewer protocol policy, and caching on or off (the
  managed CachingOptimized or CachingDisabled policy).
- **A distribution's page**: Details (ARN, domain name, comment, default root object, price
  class, aliases, last modified, web ACL with a dialog that takes a typed ARN), Enable or
  Disable, Delete (disables, waits for `Deployed`, then deletes, saying which step it's on),
  Origins (ID, domain, type, path, OAC ID), Cache behaviors (path pattern, origin, viewer
  protocol, cache policy by name, methods, functions; only the default behavior's functions
  can be changed, through a dialog listing LIVE functions per event), Invalidations (ID,
  status, created; create one from paths typed one per line; polls while in progress), and
  "Try it with curl": the instance serves a distribution at its own host and port and at
  `/_aws/cloudfront/<id>` under the instance's endpoint; the page prints `curl -k` commands
  for `/` and the default root object, and sends nothing itself.
- **Functions** (`/cloudfront/functions`): name, runtime, stages, status, last modified;
  create (name, comment, runtime `cloudfront-js-2.0` or `1.0`, starter code, an optional key
  value store), delete.
- **A function's page**: header with status, runtime, ARN, Publish and Delete; Details (both
  stages' status, ETag, last modified; the store it reads, linking to the store's page); a
  **Test** tab (event type, method, URI, headers, cookies, query string as a form or raw JSON,
  either stage; shows the output event, compute utilization, logs and error) and a **Code**
  tab (a plain textarea for DEVELOPMENT, with the store select, Save).

What's missing or awkward, against the use cases below:

- **What a stack created is half visible.** Behaviors other than the default can't be changed,
  and a behavior's origin request policy, response headers policy, Lambda@Edge associations,
  compression, TTL and trusted key groups aren't shown at all. Custom error responses,
  logging, the viewer certificate, geo restriction, HTTP version and IPv6 aren't shown.
  There's no way to see the whole configuration as JSON, which is how a person compares it
  with their CDK code or template.
- **Policies are names only.** Cache, origin request and response headers policies and origin
  access controls have no list or page, though the CDK creates the custom ones and the OAC.
  A person can't see what a cache policy keys on or which headers a response policy adds.
- **Trying it means a terminal.** The page prints curl commands but shows no answer: no status,
  no headers (`X-Cache`, `Age`, the response headers policy's), no body. The rule that the app
  sends nothing to a distribution is deliberate (the renderer reaches the instance only
  through calls); fetching through the engine would be a new protocol method, a security
  question for the plan.
- **Functions and distributions don't meet.** A function's page doesn't say which
  distributions and behaviors run it, there's no "associate" from the function (AWS's
  console has one on its Publish tab), and publishing changes LIVE for every behavior using it
  without saying so. Deleting a function in use fails with the service's error only.
- **Invalidations** show no paths (`GetInvalidation` is never called) and can't be copied to a
  new one, as AWS's console allows.
- **Code** is a plain textarea, with no diff between DEVELOPMENT and LIVE, so "what did I
  publish" means opening both stages by hand.
- **Smaller:** the web ACL dialog takes a typed ARN instead of listing the instance's WAF web
  ACLs; no tags; no copy buttons for the ID, ARN or domain name; the list has no aliases or
  last-modified column; a distribution's page doesn't link its S3 origin to the S3 console.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| CreateInvalidation | 912 | 1,480 |
| GetDistribution | 279 | (inflated: 704,512, any `get_distribution`) |
| UpdateDistribution | 241 | |
| ListDistributions | 230 | 1,736 |
| CreateDistribution | 197 | |
| GetDistributionConfig | 178 | |
| DeleteDistribution | 112 | |
| UpdateFunction | 104 | |
| GetInvalidation | 102 | |
| ListInvalidations | 71 | |
| CreateFunction (with `client-cloudfront`) | 69 | |
| DescribeFunction | 63 | |
| ListCachePolicies | 59 | |
| CreateOriginAccessControl | 56 | |
| ListFunctions (with `client-cloudfront`) | 53 | |
| GetFunction (with `client-cloudfront`) | 52 | |
| PublishFunction | 47 | |
| ListTagsForResource (with `client-cloudfront`) | 46 | |
| CreateCachePolicy | 40 | |
| TestFunction | 27 | |
| CreateResponseHeadersPolicy | 25 | |

Counts are GitHub's estimates, with forks, vendored code and tests. `CreateFunctionCommand`,
`ListFunctionsCommand`, `GetFunctionCommand` and `ListTagsForResourceCommand` alone count
Lambda's and others' commands too (1,020, 846, 1,024 and 5,000), so those rows add
`"client-cloudfront"` to the query, which undercounts instead. CloudFront's counts are two
orders of magnitude below S3's: most people never call CloudFront from code; they deploy it.

- **AWS's code library:** the getting-started scenario creates a bucket, uploads files,
  `CreateOriginAccessControl`, `CreateDistribution` with the OAC and `redirect-to-https`,
  `TagResource`, puts a bucket policy for the distribution's ARN, waits for `Deployed`; its
  cleanup is `GetDistributionConfig`, `UpdateDistribution` (disable), wait,
  `DeleteDistribution`, `DeleteOriginAccessControl`.
  [getting started][getting-started]
  The Python page has just `ListDistributions`, `GetDistributionConfig` and
  `UpdateDistribution`.
  [python][python]
- **The CDK:** `Distribution` is one `AWS::CloudFront::Distribution` holding the default and
  additional behaviors, default root object, domain names and certificate, web ACL, error
  responses, logging, geo restriction, price class. `S3BucketOrigin.withOriginAccessControl`
  creates an `OriginAccessControl` (and, from general knowledge, a bucket policy). Custom
  `CachePolicy`, `OriginRequestPolicy` and `ResponseHeadersPolicy` constructs create their
  types; the managed ones (`CACHING_OPTIMIZED`, `CORS_S3_ORIGIN`, `CORS_ALLOW_ALL_ORIGINS`)
  are referenced by ID. `PublicKey` and `KeyGroup` with a behavior's `trustedKeyGroups` make
  it require signed URLs. `experimental.EdgeFunction` (Lambda@Edge) deploys a function to
  us-east-1 through a cross-region stack.
  [construct library][construct-library]
  `Function` and `KeyValueStore` (`AWS::CloudFront::Function`, `AWS::CloudFront::KeyValueStore`)
  weren't in the parts of the page read; their types are created by the release (unverified
  as to the construct's props). `BucketDeployment` with `distribution` and
  `distributionPaths` invalidates after a deploy through a custom resource (unverified), which
  AWS Emulator UI's Deploy page may strip.

Tiers:

- **Core:** ListDistributions, GetDistribution, GetDistributionConfig, UpdateDistribution
  (enable, disable, behaviors' functions), CreateDistribution, DeleteDistribution,
  CreateInvalidation, ListInvalidations. The top of every count, and the code library's
  scenario. For functions: ListFunctions, DescribeFunction, GetFunction, UpdateFunction,
  TestFunction, PublishFunction, CreateFunction, DeleteFunction, which are one workflow.
- **Common:** GetInvalidation (its paths); reading the policies a stack created
  (ListCachePolicies, GetCachePolicy, ListOriginRequestPolicies, ListResponseHeadersPolicies,
  GetResponseHeadersPolicy); origin access controls (ListOriginAccessControls,
  GetOriginAccessControl); `ListDistributionsBy…` for "used by"; tags.
- **Rare or production-only:** staging distributions and continuous deployment, multi-tenant
  distributions and connection groups, Anycast IP lists, VPC origins, trust stores and
  connection functions, real-time logs, monitoring subscriptions, field-level encryption, key
  groups and public keys (unless a stack uses signed URLs), legacy origin access identities,
  streaming distributions, DNS and managed-certificate checks. Little meaning on a local
  instance; all stay reachable from the generic console.

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack created: a distribution's origins and every behavior with its policies,
   functions and error responses, in the words of their CDK code, and copy its ID, ARN or
   domain name for their tests.
2. Fetch through the distribution and see the answer: status, the headers CloudFront adds or a
   policy sets (`X-Cache`, `Age`, CORS), the body; check that a path reaches the origin its
   behavior names, and that a missing path gets the error page.
3. Write, test and publish a CloudFront Function: edit the code, test it against a request or
   response event, publish, and see it act on a real fetch.
4. Invalidate after changing the origin's content (`/*` most often), and watch it complete.
5. Change a behavior for a quick experiment: which function runs, which cache policy, the
   viewer protocol; enable or disable the distribution.
6. Create a distribution in front of a bucket by hand, to try something before writing CDK.
7. Read a policy: what a cache policy keys on and its TTLs, which headers a response headers
   policy adds, how an origin access control signs; and which distributions use it.
8. Reset state: delete a distribution (disable, wait, delete) and the functions, policies and
   OACs it leaves behind.

### How AWS presents it

Researched 2026-12-18 from the CloudFront developer guide; items marked (unverified) come from
general knowledge of the console, not from a page read.

- **Distributions:** a list with ID, description, domain name, origins, status and last
  modified (unverified as columns); a distribution's page has a Details section whose Last
  modified field shows **Deploying** until a change has propagated, then the date; general
  settings change through **Edit**, the rest through a tab per kind of setting.
  [update a distribution][update-a-distribution]
- **Tabs:** the guide names **Origins**, **Behaviors**, **Error pages** and **Invalidations**;
  General, Security, Logging and Tags are also tabs (unverified). Deleting an origin first
  means moving the behaviors that use it.
  [error pages][error-pages]
- **Invalidations tab:** **Create invalidation** with one path per line (`*` allowed); the last
  100 invalidations; **View details** shows the distribution, ID, status, creation time and
  every path; **Copy to new** starts a new invalidation from an old one's paths. An
  invalidation can't be canceled or removed from the list.
  [invalidate files][invalidate-files]
- **Functions:** Create function (name, description, runtime), then a code editor with
  **Save changes**; a **Test** tab (event type Viewer request or Viewer response, the request
  and response fields with lowercase names, **Edit JSON** for the raw event, up to 10 saved
  test events per function; the output event, logs, errors and compute utilization, with
  bands: up to 50 fine, 51 to 70 worth optimizing, over 70 likely throttled); a **Publish**
  tab with **Publish function** and **Add association** (distribution, event type, cache
  behavior), and an **Associated CloudFront distributions** section with **View
  distribution**. Only LIVE can be associated; functions run on viewer request and viewer
  response only.
  [test](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/test-function.html),
  [publish][publish],
  [associate][associate],
  [tutorial][tutorial]
- **Policies:** cache, origin request and response headers policies each have a page of
  their own under Policies, with managed and custom tabs; origin access controls sit under
  Security (unverified).

### How others present it

- **Google Cloud CDN:** an origin's **Cache invalidation** tab invalidates by host, path
  (`/images/*`, `/*`), HTTP status, content type, origin and cache tags, combined with AND;
  history isn't on the tab but in Cloud Logging, one entry when accepted and one when done.
  Worth taking: invalidation as a small form with the common choices; less: no history.
  [invalidating](https://docs.cloud.google.com/cdn/docs/invalidating-cached-content)
- **Azure Front Door manager:** one page per endpoint lists its routes, each joining domains
  to one origin group, with security policies (WAF) beside them; an endpoint and a route can
  each be enabled or disabled. Route matching is documented as protocol, then host, then the
  most specific path. Worth taking: routes and their origins on one page, enable per route.
  [manager](https://learn.microsoft.com/en-us/azure/frontdoor/manager),
  [route matching](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-route-matching)
- **Cloudflare Workers playground:** the code editor beside a live preview that reloads as
  the code changes, a path box, an **HTTP** tab to send a request with headers and a body,
  and a log viewer under the preview for `console.log`. Worth taking: code, test request and
  logs side by side, rerun on save.
  [playground](https://developers.cloudflare.com/workers/playground/)
- **LocalStack:** its resource browser lists, creates, edits and deletes distributions;
  distributions answer at `<id>.cloudfront.net` names that need local DNS; only viewer-request
  functions run, and nothing is cached. Nothing distinctive to take, but it confirms that a
  local CDN's value is in fetching through it.
  [cloudfront](https://docs.localstack.cloud/aws/services/cloudfront/)

Not confirmed from docs: AWS's list columns and full tab set, the policy pages' layout, Azure's
portal layout beyond the manager's overview.

Ideas ranked for a person running the emulator locally:

1. Fetch a path through the distribution and show the status, headers and body, with which
   behavior matched and why (Cloudflare's HTTP tab, Azure's route matching). Answers use cases
   2, 3 and 5 without a terminal; needs an engine method and a decision on the app sending
   requests to the instance.
2. Every behavior in full: path pattern, origin, viewer protocol, methods, the three policies
   by name and linked, functions and Lambda@Edge per event, compression; plus error
   responses; and the whole configuration as JSON with a copy button (AWS's tabs).
3. Functions and distributions linked both ways: "Used by" on a function (every distribution
   and behavior running it, read from their configurations), associate from the function's
   page (AWS's Publish tab), any behavior's functions editable from the distribution.
4. Edit, test, publish in one place: the code beside the test event and its output, test on
   save, a diff of DEVELOPMENT against LIVE before publishing, saying which behaviors publish
   will change (Cloudflare's playground, AWS's Test tab).
5. Invalidations with their paths, "Copy to new", and one-click `/*` (AWS, Google).
6. Policies and origin access controls listed and readable, each with "used by" through the
   `ListDistributionsBy…` operations (AWS's Policies pages).
7. Copy buttons for the ID, ARN, domain name and the instance's URLs; links from an S3 origin
   to its bucket, and from the web ACL to WAF's console, picked from a list.
8. Saved test events per function (AWS keeps 10), kept in the renderer.

[getting-started]: https://docs.aws.amazon.com/code-library/latest/ug/cloudfront_example_cloudfront_GettingStarted_section.html
[python]: https://docs.aws.amazon.com/code-library/latest/ug/python_3_cloudfront_code_examples.html
[construct-library]: https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_cloudfront-readme.html
[update-a-distribution]: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowToUpdateDistribution.html
[error-pages]: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/custom-error-pages-procedure.html
[invalidate-files]: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Invalidation_Requests.html
[publish]: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/publish-function.html
[associate]: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/associate-function.html
[tutorial]: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/functions-tutorial.html

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **The instance serves a distribution** at `<endpoint>/_aws/cloudfront/<ID>` (and on a port of
  its own, its domain name), with `X-Cache` (Miss, then Hit with an `Age`), `Via` and
  `X-Amz-Cf-Id`, the response headers policy's header on matching paths, and a 403 from S3 with
  OAC for a missing key (the 404 error response didn't replace it).
- **Caching and invalidation:** an overwritten object stays cached until an invalidation of `/*`,
  which goes InProgress then Completed.
- **Functions run:** a viewer-response function's header appears on responses; TestFunction
  returns the output and logs; stale ETags fail with `InvalidIfMatchVersion`; a function in use
  can't be deleted (`FunctionInUse`).
- Managed and custom policies, OACs, tags and the reverse lookups
  (`ListDistributionsByCachePolicyId`, …) work; an enabled distribution can't be deleted.

What the probe should look for, from the model and AWS's docs:

- Managed policies: whether `ListCachePolicies --type managed` lists AWS's managed policies
  with AWS's IDs (the current console finds CachingOptimized and CachingDisabled by name), and
  likewise for origin request and response headers policies.
- `CreateDistribution`: `Status` `InProgress`, then `Deployed` (how long, and whether it ever
  moves); `DomainName` (on AWS `<id>.cloudfront.net`; here a host and port, which the current
  console's curl commands assume); the ETag; a configuration with two behaviors, an OAC, a
  response headers policy and a custom error response kept whole by `GetDistributionConfig`.
- Serving, at the distribution's own host and port and at `/_aws/cloudfront/<id>`: `/` gives
  the default root object; a path pattern picks its behavior; whether a second GET is a cache
  hit (`X-Cache: Hit from cloudfront`, `Age`) and a change at the origin stays hidden until an
  invalidation; whether the response headers policy's headers and CORS appear; whether a
  missing key gets the error page and its code; whether plain HTTP to a `redirect-to-https`
  behavior gets a 301; whether OAC signing works with the bucket policy (and fails without it).
- Invalidations: `InProgress` then `Completed`; `GetInvalidation` returns the paths; the list's
  order.
- Functions: `CreateFunction` leaves it `UNPUBLISHED` in DEVELOPMENT only; `GetFunction`
  returns the same code; `TestFunction` returns the output event, logs, an error and
  `ComputeUtilization`; what happens to invalid code (refused at update, or reported by the
  test); a stale `IfMatch` answers `PreconditionFailed`; `PublishFunction` makes LIVE; a
  viewer-response function on the default behavior changes a real fetch (LocalStack runs only
  viewer-request functions, so this is worth seeing); `DeleteFunction` while associated answers
  `FunctionInUse`.
- `UpdateDistribution` with a stale ETag answers `PreconditionFailed`; `DeleteDistribution`
  while enabled answers `DistributionNotDisabled`; disabling makes it stop serving.
- Tags, and `ListDistributionsByCachePolicyId` and `…ByResponseHeadersPolicyId` naming the
  distribution, which a "used by" list would rely on.
- Deleting the OAC and the custom policies once nothing uses them.

The probe script, to run again on a new release (needs jq and curl):

```sh
#!/usr/bin/env bash
# Probes CloudFront on a throwaway emulator: the core and common operations in a
# realistic order, as a CDK stack and a person at the console would use them.
# Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-cloudfront.sh
# Lines starting CHECK name what to compare against AWS's docs.
set -uo pipefail

b=probe-site
fn=probe-add-header
tmp="$(mktemp -d)"
cf() { aws cloudfront "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
fetch() { curl -sk -o "$tmp/body" -D "$tmp/headers" -w '%{http_code}\n' "$1"; }
show() {
  grep -iE '^(HTTP|content-type|x-cache|age|via|x-amz-cf-|x-probe|cache-control|location)' "$tmp/headers"
  head -c 200 "$tmp/body"
  echo
}

step "Origin: a bucket with index.html, error.html and a JSON object"
aws s3api create-bucket --bucket "$b" >/dev/null
printf '<h1>home</h1>\n' >"$tmp/index.html"
printf '<h1>not found</h1>\n' >"$tmp/error.html"
printf '{"v": 1}\n' >"$tmp/data.json"
aws s3api put-object --bucket "$b" --key index.html --body "$tmp/index.html" --content-type text/html >/dev/null
aws s3api put-object --bucket "$b" --key error.html --body "$tmp/error.html" --content-type text/html >/dev/null
aws s3api put-object --bucket "$b" --key api/data.json --body "$tmp/data.json" --content-type application/json >/dev/null

step "ListCachePolicies (managed), ListOriginRequestPolicies, ListResponseHeadersPolicies"
cf list-cache-policies --type managed --query 'CachePolicyList.Items[].CachePolicy.[Id,CachePolicyConfig.Name]'
cf list-origin-request-policies --type managed --query 'OriginRequestPolicyList.Items[].OriginRequestPolicy.[Id,OriginRequestPolicyConfig.Name]'
cf list-response-headers-policies --type managed --query 'ResponseHeadersPolicyList.Items[].ResponseHeadersPolicy.[Id,ResponseHeadersPolicyConfig.Name]'
check "AWS lists CachingOptimized 658327ea-f89d-4fab-a63d-7e88639e58f6 and CachingDisabled 4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
optimized="$(aws cloudfront list-cache-policies --type managed --output json |
  jq -r '.CachePolicyList.Items[].CachePolicy | select(.CachePolicyConfig.Name=="Managed-CachingOptimized") | .Id')"
disabled="$(aws cloudfront list-cache-policies --type managed --output json |
  jq -r '.CachePolicyList.Items[].CachePolicy | select(.CachePolicyConfig.Name=="Managed-CachingDisabled") | .Id')"
echo "optimized=$optimized disabled=$disabled"

step "CreateOriginAccessControl, ListOriginAccessControls"
oac="$(aws cloudfront create-origin-access-control --output json --origin-access-control-config \
  "Name=probe-oac,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3" |
  jq -r .OriginAccessControl.Id)"
echo "oac=$oac"
cf list-origin-access-controls --query 'OriginAccessControlList.Items[].[Id,Name,OriginAccessControlOriginType]'

step "CreateResponseHeadersPolicy (a custom header, CORS), CreateCachePolicy (custom TTLs)"
rhp="$(aws cloudfront create-response-headers-policy --output json --response-headers-policy-config '{
  "Name": "probe-headers",
  "CustomHeadersConfig": {"Quantity": 1, "Items": [{"Header": "X-Probe-Policy", "Value": "yes", "Override": true}]},
  "CorsConfig": {"AccessControlAllowOrigins": {"Quantity": 1, "Items": ["*"]},
    "AccessControlAllowHeaders": {"Quantity": 1, "Items": ["*"]},
    "AccessControlAllowMethods": {"Quantity": 2, "Items": ["GET", "HEAD"]},
    "AccessControlAllowCredentials": false, "OriginOverride": true}}' | jq -r .ResponseHeadersPolicy.Id)"
echo "rhp=$rhp"
cp_id="$(aws cloudfront create-cache-policy --output json --cache-policy-config '{
  "Name": "probe-short-ttl", "MinTTL": 0, "DefaultTTL": 5, "MaxTTL": 10,
  "ParametersInCacheKeyAndForwardedToOrigin": {"EnableAcceptEncodingGzip": true, "EnableAcceptEncodingBrotli": true,
    "HeadersConfig": {"HeaderBehavior": "none"}, "CookiesConfig": {"CookieBehavior": "none"},
    "QueryStringsConfig": {"QueryStringBehavior": "all"}}}' | jq -r .CachePolicy.Id)"
echo "cache policy=$cp_id"
cf list-cache-policies --type custom --query 'CachePolicyList.Items[].CachePolicy.[Id,CachePolicyConfig.Name]'

step "CreateDistribution: S3 origin with OAC, default behavior, /api/* behavior, a 404 error response"
cat >"$tmp/dist.json" <<JSON
{
  "CallerReference": "probe-$(date +%s)",
  "Comment": "probe",
  "Enabled": true,
  "DefaultRootObject": "index.html",
  "Origins": {"Quantity": 1, "Items": [{
    "Id": "site", "DomainName": "$b.s3.us-east-1.amazonaws.com",
    "OriginAccessControlId": "$oac", "S3OriginConfig": {"OriginAccessIdentity": ""}}]},
  "DefaultCacheBehavior": {"TargetOriginId": "site", "ViewerProtocolPolicy": "redirect-to-https",
    "CachePolicyId": "$optimized", "ResponseHeadersPolicyId": "$rhp"},
  "CacheBehaviors": {"Quantity": 1, "Items": [{"PathPattern": "/api/*", "TargetOriginId": "site",
    "ViewerProtocolPolicy": "https-only", "CachePolicyId": "$disabled"}]},
  "CustomErrorResponses": {"Quantity": 1, "Items": [{"ErrorCode": 404,
    "ResponsePagePath": "/error.html", "ResponseCode": "404", "ErrorCachingMinTTL": 10}]}
}
JSON
created="$(aws cloudfront create-distribution --distribution-config "file://$tmp/dist.json" --output json 2>&1)"
echo "$created" | jq '{Id: .Distribution.Id, ARN: .Distribution.ARN, Domain: .Distribution.DomainName, Status: .Distribution.Status, ETag}' 2>/dev/null || echo "$created"
id="$(echo "$created" | jq -r .Distribution.Id)"
arn="$(echo "$created" | jq -r .Distribution.ARN)"
domain="$(echo "$created" | jq -r .Distribution.DomainName)"
check "Status starts InProgress and turns Deployed; DomainName is <id>.cloudfront.net on AWS, a host:port here?"

step "PutBucketPolicy for the distribution (as the CDK and AWS's tutorial do)"
aws s3api put-bucket-policy --bucket "$b" --policy "$(jq -nc --arg b "$b" --arg arn "$arn" '{
  Version: "2012-10-17", Statement: [{Effect: "Allow", Principal: {Service: "cloudfront.amazonaws.com"},
  Action: "s3:GetObject", Resource: "arn:aws:s3:::\($b)/*", Condition: {StringEquals: {"AWS:SourceArn": $arn}}}]}')"

step "ListDistributions, GetDistribution, GetDistributionConfig (ETag)"
cf list-distributions --query 'DistributionList.Items[].[Id,DomainName,Status,Enabled,Comment]'
for _ in $(seq 1 30); do
  status="$(aws cloudfront get-distribution --id "$id" --output json | jq -r .Distribution.Status)"
  [ "$status" = Deployed ] && break
  sleep 2
done
echo "status after waiting: $status"
[ "$status" = Deployed ] || check "never reached Deployed within 60 s"
cf get-distribution --id "$id" --query 'Distribution.{InProgressInvalidationBatches:InProgressInvalidationBatches,ActiveTrustedKeyGroups:ActiveTrustedKeyGroups,LastModifiedTime:LastModifiedTime}'
cf get-distribution-config --id "$id" --query '{ETag:ETag,Behaviors:DistributionConfig.CacheBehaviors.Items[].PathPattern,Errors:DistributionConfig.CustomErrorResponses}'

step "Fetch through the instance: /, /index.html, /api/data.json twice (X-Cache), a missing path (error page)"
bases=("$EMULATOR_ENDPOINT/_aws/cloudfront/$id")
case "$domain" in *.cloudfront.net) ;; *) bases+=("https://$domain") ;; esac
for base in "${bases[@]}"; do
  echo "-- base $base"
  fetch "$base/" && show
  fetch "$base/index.html" && show
  fetch "$base/index.html" && show
  check "second GET of /index.html: X-Cache 'Hit from cloudfront' and an Age header, as on AWS?"
  fetch "$base/api/data.json" && show
  fetch "$base/nope.html" && show
  check "/nope.html: 404 (S3 with OAC answers 403 for a missing key without ListBucket) with error.html's body?"
  check "X-Probe-Policy and CORS headers from the response headers policy on /; not on /api/*"
done
fetch "${bases[0]/https:/http:}/" && show
check "plain HTTP to a redirect-to-https behavior: 301 with Location, or does the instance only speak HTTPS?"

step "Overwrite index.html, fetch again (cached?), CreateInvalidation /*, fetch again"
printf '<h1>home v2</h1>\n' >"$tmp/index.html"
aws s3api put-object --bucket "$b" --key index.html --body "$tmp/index.html" --content-type text/html >/dev/null
fetch "${bases[0]}/index.html" && show
check "still 'home' (served from cache) or already 'home v2' (no cache)?"
inv="$(aws cloudfront create-invalidation --distribution-id "$id" --paths '/*' '/index.html' --output json | jq -r .Invalidation.Id)"
echo "invalidation=$inv"
cf get-invalidation --distribution-id "$id" --id "$inv" --query 'Invalidation.{Status:Status,Paths:InvalidationBatch.Paths,Created:CreateTime}'
sleep 3
cf list-invalidations --distribution-id "$id" --query 'InvalidationList.Items[].[Id,Status,CreateTime]'
check "Status InProgress then Completed; ListInvalidations newest first"
fetch "${bases[0]}/index.html" && show

step "CloudFront Function: CreateFunction (cloudfront-js-2.0), DescribeFunction, GetFunction"
cat >"$tmp/fn.js" <<'JS'
function handler(event) {
  var response = event.response;
  console.log("uri " + event.request.uri);
  response.headers["x-probe-function"] = { value: "ran" };
  return response;
}
JS
etag="$(aws cloudfront create-function --name "$fn" --function-code "fileb://$tmp/fn.js" \
  --function-config 'Comment=probe,Runtime=cloudfront-js-2.0' --output json | jq -r .ETag)"
cf describe-function --name "$fn" --query 'FunctionSummary.{Status:Status,Stage:FunctionMetadata.Stage,ARN:FunctionMetadata.FunctionARN,Runtime:FunctionConfig.Runtime}'
aws cloudfront get-function --name "$fn" --stage DEVELOPMENT "$tmp/got.js" >/dev/null && cmp -s "$tmp/fn.js" "$tmp/got.js" && echo "code matches" || check "GetFunction code differs"
cf list-functions --query 'FunctionList.Items[].[Name,Status,FunctionMetadata.Stage]'
check "Status UNPUBLISHED, stage DEVELOPMENT only; ListFunctions --stage LIVE empty"
cf list-functions --stage LIVE --query 'FunctionList.Items[].Name'

step "TestFunction (viewer-response event) on DEVELOPMENT"
cat >"$tmp/event.json" <<'JSON'
{"version": "1.0", "context": {"eventType": "viewer-response"}, "viewer": {"ip": "198.51.100.11"},
 "request": {"method": "GET", "uri": "/index.html", "querystring": {}, "headers": {}, "cookies": {}},
 "response": {"statusCode": 200, "statusDescription": "OK", "headers": {}, "cookies": {}}}
JSON
cf test-function --name "$fn" --if-match "$etag" --stage DEVELOPMENT --event-object "fileb://$tmp/event.json" \
  --query 'TestResult.{Output:FunctionOutput,Logs:FunctionExecutionLogs,Error:FunctionErrorMessage,Compute:ComputeUtilization}'
check "FunctionOutput is the event with x-probe-function; logs hold 'uri /index.html'; ComputeUtilization a number"

step "UpdateFunction with a syntax error, then TestFunction (error message?)"
printf 'function handler(event) { return event.response\n' >"$tmp/bad.js"
etag="$(aws cloudfront update-function --name "$fn" --if-match "$etag" --function-code "fileb://$tmp/bad.js" \
  --function-config 'Comment=probe,Runtime=cloudfront-js-2.0' --output json | jq -r .ETag)"
cf test-function --name "$fn" --if-match "$etag" --stage DEVELOPMENT --event-object "fileb://$tmp/event.json" \
  --query 'TestResult.FunctionErrorMessage'
check "AWS refuses invalid code at UpdateFunction (InvalidArgument) or reports it in the test?"
etag="$(aws cloudfront describe-function --name "$fn" --output json | jq -r .ETag)"
etag="$(aws cloudfront update-function --name "$fn" --if-match "$etag" --function-code "fileb://$tmp/fn.js" \
  --function-config 'Comment=probe,Runtime=cloudfront-js-2.0' --output json | jq -r .ETag)"

step "UpdateFunction with a stale ETag (AWS: PreconditionFailed)"
cf update-function --name "$fn" --if-match stale --function-code "fileb://$tmp/fn.js" \
  --function-config 'Comment=probe,Runtime=cloudfront-js-2.0'

step "PublishFunction, DescribeFunction LIVE"
cf publish-function --name "$fn" --if-match "$etag" --query 'FunctionSummary.{Status:Status,Stage:FunctionMetadata.Stage}'
cf describe-function --name "$fn" --stage LIVE --query 'FunctionSummary.{Status:Status,Stage:FunctionMetadata.Stage,ARN:FunctionMetadata.FunctionARN}'
fnarn="$(aws cloudfront describe-function --name "$fn" --stage LIVE --output json | jq -r .FunctionSummary.FunctionMetadata.FunctionARN)"

step "UpdateDistribution: run the function on the default behavior's viewer-response"
aws cloudfront get-distribution-config --id "$id" --output json >"$tmp/cfg.json"
detag="$(jq -r .ETag "$tmp/cfg.json")"
jq --arg arn "$fnarn" '.DistributionConfig | .DefaultCacheBehavior.FunctionAssociations =
  {Quantity: 1, Items: [{EventType: "viewer-response", FunctionARN: $arn}]}' "$tmp/cfg.json" >"$tmp/new.json"
cf update-distribution --id "$id" --if-match "$detag" --distribution-config "file://$tmp/new.json" \
  --query 'Distribution.{Status:Status,Functions:DistributionConfig.DefaultCacheBehavior.FunctionAssociations}'
sleep 3
fetch "${bases[0]}/index.html" && show
check "x-probe-function: ran on the response (the emulator runs viewer-response functions?)"

step "UpdateDistribution with a stale ETag (AWS: PreconditionFailed)"
cf update-distribution --id "$id" --if-match stale --distribution-config "file://$tmp/new.json"

step "DeleteFunction while a distribution uses it (AWS: FunctionInUse)"
fetag="$(aws cloudfront describe-function --name "$fn" --output json | jq -r .ETag)"
cf delete-function --name "$fn" --if-match "$fetag"

step "Tags: TagResource, ListTagsForResource, UntagResource"
cf tag-resource --resource "$arn" --tags 'Items=[{Key=env,Value=dev}]'
cf list-tags-for-resource --resource "$arn"
cf untag-resource --resource "$arn" --tag-keys 'Items=[env]'
cf list-tags-for-resource --resource "$arn"

step "Reverse lookups: ListDistributionsByCachePolicyId, ByResponseHeadersPolicyId"
cf list-distributions-by-cache-policy-id --cache-policy-id "$disabled"
cf list-distributions-by-response-headers-policy-id --response-headers-policy-id "$rhp"
check "each lists $id"

step "DeleteDistribution while enabled (AWS: DistributionNotDisabled), then disable, wait, delete"
detag="$(aws cloudfront get-distribution-config --id "$id" --output json | jq -r .ETag)"
cf delete-distribution --id "$id" --if-match "$detag"
aws cloudfront get-distribution-config --id "$id" --output json >"$tmp/cfg.json"
detag="$(jq -r .ETag "$tmp/cfg.json")"
jq '.DistributionConfig | .Enabled = false' "$tmp/cfg.json" >"$tmp/off.json"
cf update-distribution --id "$id" --if-match "$detag" --distribution-config "file://$tmp/off.json" \
  --query 'Distribution.{Status:Status,Enabled:DistributionConfig.Enabled}'
fetch "${bases[0]}/index.html"
check "a disabled distribution serves nothing (403 or connection refused)?"
for _ in $(seq 1 30); do
  status="$(aws cloudfront get-distribution --id "$id" --output json | jq -r .Distribution.Status)"
  [ "$status" = Deployed ] && break
  sleep 2
done
echo "status after disabling: $status"
detag="$(aws cloudfront get-distribution-config --id "$id" --output json | jq -r .ETag)"
cf delete-distribution --id "$id" --if-match "$detag"
cf list-distributions --query 'DistributionList.Items[].Id'

step "Clean up: DeleteFunction, DeleteOriginAccessControl, the policies"
fetag="$(aws cloudfront describe-function --name "$fn" --output json | jq -r .ETag)"
cf delete-function --name "$fn" --if-match "$fetag"
oetag="$(aws cloudfront get-origin-access-control --id "$oac" --output json | jq -r .ETag)"
cf delete-origin-access-control --id "$oac" --if-match "$oetag"
retag="$(aws cloudfront get-response-headers-policy --id "$rhp" --output json | jq -r .ETag)"
cf delete-response-headers-policy --id "$rhp" --if-match "$retag"
cetag="$(aws cloudfront get-cache-policy --id "$cp_id" --output json | jq -r .ETag)"
cf delete-cache-policy --id "$cp_id" --if-match "$cetag"
cf list-functions --query 'FunctionList.Items[].Name'
rm -rf "$tmp"
```
## Plan

### Operations

- **Core:** ListDistributions, GetDistribution, CreateDistribution, UpdateDistribution,
  DeleteDistribution, CreateInvalidation, ListInvalidations (as now).
- **Common:** GetDistributionConfig (the configuration as JSON); GetDistribution across
  distributions (a function's "Used by").
- **Left out:** fetching through the distribution from the app (the renderer can't reach the
  instance with its CA; an engine method would, to ask about), policy and OAC pages, editing
  every behavior field (rare locally; the generic console has them).

### Workflows

- Try a path: type it, see which behavior serves it (as CloudFront matches patterns) and its
  origin, copy the curl line that trusts the instance's CA.
- Reset the cache in one click: Invalidate everything (`/*`).
- Read the configuration as a stack wrote it: JSON, with copy; copy the ID, ARN and domain.
- From a function: which distributions and behaviors run it.

### Layouts

A. **Keep the pages, extended (recommended).** The distribution's page gains the path tester,
   Invalidate everything, a Configuration section; a function's page gains Used by.

B. **Tabs on the distribution's page** (General, Behaviors, Invalidations, Try it, JSON). Tidier,
   but the path tester belongs next to the behaviors it explains.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). Fetching a path from inside the app
(idea 1) needs a new engine method that sends HTTP to the instance: ask Andrew first. No new
term; `@aws-sdk/client-cloudfront` was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/cloudfront/paths.ts`: CloudFront's path pattern matching (`*` spans slashes, `?` one
  character, case-sensitive), which behavior serves a path, and a curl line with `--cacert`.
- `try-it-section.tsx`: a path to try, the behavior and origin serving it, curl lines with copy.
  `config-json.tsx`: the configuration as JSON. `invalidations-section.tsx`: Invalidate
  everything. `distribution-page.tsx`: copy the ID, ARN and domain.
  `cloudfront-functions/function-page.tsx`: Used by. The fixed `-k` curl examples are gone: a
  curl line trusts the instance's CA, and falls back to `-k` only when the CA file isn't known.
- Tests: `test/cloudfront-paths.test.ts`. Smoke: try a path, invalidate everything, read the
  JSON; a function's Used by.

Left for the next iteration:

- Fetching from the app (ask first); policy and OAC pages; "copy to new" invalidations.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
