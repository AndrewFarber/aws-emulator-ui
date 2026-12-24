# Regions

Choosing an instance's region (ontology: instance, region, global service, rule 16), and the
inbox's capture following each user pool's region (rule 15). Status: built.

## What the emulator does (1.0.1325, probed by hand)

- Starting it takes no region. Its run folder's `config` always names `us-east-1`, the default
  for clients that read it.
- Each call's region is the one its SigV4 signature names, and each region holds its own data:
  an SQS queue or SNS topic made in `eu-west-1` is listed only there. SQS queue names and KMS
  aliases are per region.
- Global, what one region makes every region reads: account, budgets, CloudFront, CloudFront
  KeyValueStore, Cost Explorer, IAM, Organizations, Route 53, Route 53 Domains, Shield, WAF
  (classic), and, made in `us-west-2`, Global Accelerator, Network Manager and Route 53 Recovery
  Control Config. Health and Support refuse every call without a support plan
  (`SubscriptionRequiredException`), which nothing implemented gives, so they can't be checked;
  AWS's docs make them global. `calls.test.ts` checks every one it can.
- S3: `ListBuckets` lists every region's buckets from any region (`BucketRegion` empty).
  `CreateBucket` outside `us-east-1` needs `CreateBucketConfiguration.LocationConstraint`;
  without it the emulator answers `IllegalLocationConstraintException`. An object put to an
  `eu-west-1` bucket while signing for `us-east-1` succeeds.
- WAF v2's `CLOUDFRONT` scope is refused outside `us-east-1` (`WAFInvalidParameterException`).
- CloudTrail's event history is per region. Of the global services only IAM and CloudFront are
  recorded at all, in `us-east-1` whichever region signed the call.
- Lambda keeps one function namespace for every region: a function named in `us-east-1` can't
  be created again in `eu-west-1` (`ResourceConflictException`), though `eu-west-1` doesn't
  list it.

## Decisions

- Chosen per instance, managed or external, remembered per person in the renderer's
  `localStorage` (`aws-emulator-ui.regions`: port to region), like the enabled services.
- Explicit: every call names its region. No hidden state in `sdkCall`.
- The dropdown offers a fixed list of AWS's commercial regions, kept in the engine (no SDK
  partition data, which would be a new dependency). The run folder's region is always in it.
- The global services are a hand list, not derived from the models' endpoint rules. A global
  service's console quietly uses its home region, and its pages say so ("IAM is global: calls go
  to us-east-1, not eu-west-1").
- The inbox's capture follows each user pool's region (a Cognito trigger must be in its pool's
  region), with one IAM role for all of them.

## Engine

- `calls/regions.ts`: the offered regions (`regions`), the global services' home regions
  (`homeRegions`, `regionFor`), and `checkRegion`, which refuses anything but a region's
  letters, digits and dashes (a region is written into the deploy worker's config file).
  `protocol.ts` re-exports the first three for the app.
- `protocol.ts`: `region: string` (required) on `Call`, the S3 transfer and presign params and
  `DeployParams`; `RegionParams` (`{ instance, region }`) for `services.active`. The run
  folder's region stays on `InstanceStatus`, as the default.
- `calls/clients.ts`: clients cached per connection, region and service; signing and the SDK's
  `region` setting take the call's region.
- `cdk/deploy.ts`: the worker's config file takes the given region, so bootstrap and deploy
  happen there. A stack whose environment names another region is refused
  (`checkStackRegions`), a CDK Stage's (a nested assembly's) included, as the toolkit deploys
  them too; and stacks that exist in that region need confirming.
- `calls/active.ts`: `services.active` reads the region's history, plus each home region's for
  its global services, each region once.
- `inbox/`: while no region is set up, every tick looks for user pools in every offered region
  and the run folder's; after that, every fifth. A region with a pool gets a key, a queue and a
  forwarder named for its region (`aws-emulator-ui-inbox-forwarder-<region>`, for Lambda's one
  namespace). Each region backs off on its own while it fails; capture stays on while any
  set-up region works, and names the failing ones.

## App

- `components/region-menu.tsx`: the region dropdown beside the instance dropdown; the instance
  provider (`components/instance-provider.tsx`) gives `useWhere()`, the `RegionParams` every
  call and query key takes, so switching region never shows another region's cache.
- `lib/region-choice.ts`: the chosen regions' storage, the offered regions, and `whereText`
  ("9297 (eu-west-1)", or a global service's home region), which every page uses to name where
  it calls.
- `components/global-service-note.tsx`: the header's note on a global service's pages.
- WAF v2's CloudFront scope calls `us-east-1` (`api/waf/scope.ts`), and its scope select says so.
- S3's Create bucket sends `LocationConstraint` outside `us-east-1` (`api/s3/location.ts`).
- What names a region takes the chosen one: EventBridge's Put events and rule samples, Lambda's
  test, STS's credentials, SSM's references, and the copied AWS CLI commands (SSM, Secrets
  Manager, ECR's push commands, EKS's connect lines: `AWS_REGION` beside the run folder's
  profile, in `lib/shell.ts`).
- Deploy: a confirmation to update stacks holds for the region they were checked in only.
- Tests: `src/frontend/test/regions.test.ts`, `where-copy.test.ts`; the desktop smoke test
  switches to `eu-west-1`, makes a queue there, sees IAM's note, sees the queue gone back in
  `us-east-1`, and sees a deploy confirmation not carry over to another region.
