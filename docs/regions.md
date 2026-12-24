# Regions

A plan for choosing an instance's region (ontology: instance, region, global service, rule 16).
Status: agreed; being built.

## What the emulator does (1.0.1325, probed by hand)

- Starting it takes no region. Its run folder's `config` always names `us-east-1`, the default
  for clients that read it.
- Each call's region is the one its SigV4 signature names, and each region holds its own data:
  an SQS queue or SNS topic made in `eu-west-1` is listed only there.
- IAM and Route 53 are global: what one region makes, every region lists.
- S3: `ListBuckets` lists every region's buckets from any region (`BucketRegion` empty).
  `CreateBucket` outside `us-east-1` needs `CreateBucketConfiguration.LocationConstraint`;
  without it the emulator answers `IllegalLocationConstraintException`. An object put to an
  `eu-west-1` bucket while signing for `us-east-1` succeeds.
- WAF v2's `CLOUDFRONT` scope is refused outside `us-east-1` (`WAFInvalidParameterException`).
- CloudTrail's event history is per region, and IAM's events land in `us-east-1` whichever
  region signed them.

## Decisions

- Chosen per instance, remembered per person in the renderer's `localStorage`
  (`aws-emulator-ui.regions`: port to region), like the enabled services.
- Explicit: every call names its region. No hidden state in `sdkCall`.
- A global service's console quietly uses its home region, and its pages show it ("IAM is
  global: calls go to us-east-1").

## Engine

- `protocol.ts`: `region: string` (required) on `Call`, `UploadParams`, `DownloadParams`,
  `ReadObjectParams`, the presign params and the deployment params. The instance's run-folder
  region stays on `InstanceStatus` as the default.
- `calls/clients.ts`: clients cached per connection, region and service; signing and the SDK's
  `region` setting take the call's region.
- `calls/presign.ts`, `calls/transfers.ts`: the given region.
- `cdk/deploy.ts`: the worker's config file and `aws://<account>/<region>` take the given region,
  so bootstrap and deploy happen there. The Deploy page checks the assembly's stacks name the
  same region (or none) and refuses otherwise.
- `services.active` takes a region: the instance's history in that region, plus `us-east-1` for
  the global services (their events land there).
- Tests (`calls.test.ts`, real emulator): a queue made in one region isn't listed in another; an
  IAM role is; a deployment into `eu-west-1` lands there.

## App

- A region dropdown beside the instance dropdown (`components/instance-menu.tsx`); the instance
  provider exposes `{ instance, region }`.
- Every `src/api/<service>/client.ts` call and every query key takes the region next to the
  instance (about 520 calls, 35 query files): switching region can never show another region's
  cache. Done service by service, one commit each, the type-checker finding every call site once
  `sdkCall` requires it.
- Home regions: `src/frontend/src/api/regions.ts` maps the global services to theirs (`iam`,
  `route53`, `cloudfront`, `cloudfrontkeyvaluestore`: `us-east-1`); a console's client uses
  `regionFor(service, region)`. WAF v2's CloudFront scope and ACM's "for CloudFront" choice use
  `us-east-1` in their own clients. `test/regions.test.ts` covers it.
- The page header of a global service's console, and of those scoped pages, says where calls go.
- S3's Create bucket sends `LocationConstraint` outside `us-east-1`; the bucket list shows every
  region's buckets (as AWS's console does), with each one's region.
- Places that read `instance.region` or default to `"us-east-1"` (EventBridge Put events,
  Lambda test, STS credentials, ECR push commands, SSM references, EKS connect, `lib/shell.ts`)
  take the chosen region.
- The catalog's call page and the generic console call in the chosen region (or the home region
  of a global service).
- Smoke test: switch an instance to `eu-west-1`, create a queue, switch back, see it gone.

- The dropdown offers a fixed list of AWS's commercial regions, kept in the app (no SDK
  partition data, which would be a new dependency). The run folder's region is always in it.
- The global services are a hand list in the app, not derived from the models' endpoint rules.
- External instances remember their region too, by port, like managed ones.
- The inbox's capture (rule 15) follows each user pool's region: every fifth tick it looks for
  user pools in every offered region, and sets up a key, a queue and a forwarder in each region
  that has one (a Cognito trigger must be in its pool's region), with one IAM role for all.
  Each pool and message names its region. 1.0.1325's Lambda keeps one function namespace for
  every region (a function named in us-east-1 can't be created again in eu-west-1, though
  eu-west-1 doesn't list it), so each region's forwarder is named for its region.
