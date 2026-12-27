# AWS Emulator UI ontology

The terms and rules every part of AWS Emulator UI uses: the engine, the app, the protocol between them,
docs and tests. It is binding. Code that needs a concept or rule not here stops and asks for a
change to this file first; a person approves it. Don't work around it with a synonym.

AWS Emulator UI runs the AWS Emulator locally, shows what each service holds, calls any operation, and
deploys CDK assemblies onto it. Other emulators, other clouds and real AWS are out of scope.

## AWS's terms

AWS Emulator UI uses AWS's own words, with AWS's meaning, and doesn't redefine them:

- **Smithy** for the API: service, operation, input, output, error, member, trait, model resource
  (with its lifecycle operations), shape, and the shape types. A service's ID is its `sdkId`,
  lowercased, without spaces (`s3`); a shape's ID is its Smithy shape ID
  (`com.amazonaws.s3#CORSRule`).
- **CloudFormation** for stacks: template, stack, stack resource, resource type, output.
- **The CDK** for deploying: assembly (a cloud assembly, `cdk.out`), asset, bootstrap.
- **Docker** for running a container: image, container, published port, label.
- **AWS** for where calls go: account, region (`eu-west-1`), and global service: a service whose
  data every region shares, called in one home region (IAM, Route 53 and CloudFront: `us-east-1`).

"Resource" clashes, so always qualify it: a Smithy resource is a **model resource**; a
CloudFormation resource is a **stack resource** (CloudFormation's own API says `StackResource`).
"Resource type" stays as is: only CloudFormation has one.

## AWS Emulator UI's terms

| Term       | Definition                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------- |
| Release    | One version of the AWS Emulator: `1.0.1296`                                                  |
| Catalog    | What AWS Emulator UI knows about one release: its Smithy models and its coverage, extracted from the release's source and published once to the project's GitHub releases. **Shipped** when the app is built with it; **downloaded** when the person fetched it |
| Coverage   | Whether a release handles an operation or a resource type. An operation is **implemented** or **not implemented**; a resource type is **created** or **not created** |
| Instance   | One running AWS Emulator, identified by its port: `9297`. **Managed** when AWS Emulator UI started it, **external** otherwise. A managed instance runs as a **process** (the `aws-emulator` on the person's PATH) or in a **container** (Docker's, from an image the app builds from the release's package, as AWS's guide does). Its **region** is the one the app calls it in: the region its run folder names (`us-east-1`) until the person chooses another for it. Every region of an instance holds its own data; the emulator keeps them all. Its **enabled** regions are those its Account service lists as enabled: the emulator copies AWS's opt-in regions, which start disabled, and refuses most services' calls in them |
| Call       | One operation sent to one instance                                                           |
| Deployment | One run that bootstraps an instance if needed, then deploys an assembly onto it through the CDK's toolkit |
| Console    | The app's pages for one service, as in "the S3 console": **generic** (built from its model) until a **custom** one replaces it |
| Category   | The group AWS's console puts a service in: Compute, Storage, Database, Networking & Content Delivery, … AWS Emulator UI's own data, since AWS's models don't carry it. **Other** is AWS Emulator UI's own, last: for a service the app names no category for, as a downloaded catalog of another release may have |
| Enabled service | A service the person chose to see. The left panel shows only enabled services, by category, each with its operations and its custom pages if any, and its generic console (listed when it has no custom one; otherwise reached from its operations). None is enabled until the person picks it |
| Active service | A service with at least one successful write call in the instance's CloudTrail event history: an event with `ReadOnly` false and no error code, whoever made the call (the app, a deployment, anyone else). It stays active after what it made is deleted, until the instance stops. A service whose calls the release doesn't record in CloudTrail is never active, whatever it holds |
| Inbox      | One instance's messages the emulator would have delivered to a person (a Cognito code or temporary password, by email or SMS), as the engine captured them, newest first. AWS Emulator UI's own: the emulator delivers nothing outside itself, and no operation reads these messages back. Kept only while the app runs |
| Capture    | The setup in one region of an instance that makes the emulator forward its messages to the inbox: for Cognito, a KMS key, an SQS queue and a forwarder function in that region, and one IAM role for every region, all named and tagged as AWS Emulator UI's, and each user pool's custom sender triggers pointing at its region's function |
| Engine     | AWS Emulator UI's core, in the app's main process: runs instances, calls and deployments for the app |
| App        | The Electron desktop app; the only way people use AWS Emulator UI                                   |

## Rules

| #  | Rule | Enforced by |
| -- | ---- | ----------- |
| 1  | Never stop an external instance. Never start an instance on a busy port. Telemetry is off for every instance AWS Emulator UI starts. | Tests: `src/engine/test/instances.test.ts` |
| 2  | A release's services, operations and shapes come from its own Smithy models, never from another release or an outside model. | Tests: `src/engine/test/catalog.test.ts` |
| 3  | Coverage comes only from the release's source, through the extractor; never set by hand. An operation is not implemented when its handler is a scaffolded stub or isn't wired; a resource type is not created when CloudFormation doesn't recognise it or creates nothing for it. Everything else is implemented or created. Neither means correct: the app marks only "not implemented" and "not created", and never claims more. | Extractor tests: `src/engine/test/catalog.test.ts` |
| 4  | An instance uses its own release's catalog, shipped or downloaded. When that release has none, it uses the newest catalog, the app says so, and offers to download the release's catalog. | Tests: `src/engine/test/catalog.test.ts` |
| 5  | The app never decides coverage or reads emulator files; it shows what the engine returns. | The UI's types are the engine's protocol (`src/frontend/src/api/types.ts` re-exports it) |
| 6  | A generic console holds no per-service code; it's built only from the service's model. | Review of `src/frontend/src/features/console/`; the smoke test opens S3's |
| 7  | AWS Emulator UI never synthesizes an assembly or runs its code, never writes into it, and reads it only from a folder the person chose. Stripping writes a new assembly, only into an empty folder or one it stripped before. | Tests: `src/engine/test/cdk.test.ts` (strip, and a deployment leaves its assembly as it was); method flags (`mainOnly`) and chosen folders (`src/desktop/src/ipc.ts`) |
| 8  | Deploy only onto a managed instance. Updating an existing stack is destructive, and the app confirms it first. | Tests: `src/engine/test/cdk.test.ts`; the desktop smoke test |
| 9  | A deployment's result lists every resource type the release doesn't create, and every custom resource, even when CloudFormation reports success: the emulator's CloudFormation has reported success while skipping them. | Tests: `src/engine/test/cdk.test.ts`, e2e (emulator mode) |
| 10 | Bootstrap, asset publishing and stack deployment go through the CDK's toolkit; AWS Emulator UI doesn't reimplement them. | Review |
| 11 | Every catalogued service has exactly one category. The app names one for every service of the release it ships; any other service is in Other. | Tests: `src/engine/test/catalog.test.ts` (the shipped catalogs; categories in `src/engine/src/catalog/categories.ts`) |
| 12 | Enabling a service changes only what the person sees, never what the engine can call: every catalogued service stays reachable from the catalog. | The desktop smoke test (`src/desktop/test/smoke.mjs`): a service that isn't enabled stays in the Catalog page's list, with its operations and generic console |
| 13 | Every catalog comes from this project's GitHub releases, published once per release by its publish-catalog workflow on main and never changed, so every version of the app reads every catalog: a catalog's fields only ever grow. The shipped catalog is the one the app's manifest names (`src/engine/shipped-catalog.json`): its attestation is checked when the app is pointed at it, and every file is fetched by its SHA-256. A catalog is downloaded only when the person asks, and is kept only when its attestation verifies (signed through Sigstore by that workflow on main) and every file matches the attested manifest. A catalog that fails is never written. | Tests: `src/engine/test/catalog-download.test.ts` |
| 14 | Whether a service is active comes only from the instance's CloudTrail event history; the app never infers it by listing what a service holds or from its own record of calls. The page that lists active services says they are active since the instance started. | Tests: `src/engine/test/active.test.ts` (a real emulator's history: writes count, reads and failed calls don't); the desktop smoke test (a fresh instance has none) |
| 15 | Capture is on for every managed instance, and on for an external instance only when the person switches it on there. It sets nothing up in a region, and makes no write call there, until that region has a user pool; each pool's messages come through its own region's setup, so an instance without a user pool shows no activity of its own (rule 14). It sets up only in enabled regions: a pool in a region that isn't enabled is listed as not captured, with that reason. Switching it off removes the trigger from every pool it set and deletes what it created (the KMS key is scheduled for deletion, the shortest wait KMS allows). It never replaces a custom sender trigger the person set: such a pool is listed as not captured. When it changes a pool, it changes only the custom sender triggers and their KMS key, and writes every other setting back as it read it. | Tests: `src/engine/test/inbox.test.ts` |
| 16 | Every call, upload, download, presigned URL and deployment names its region, and the engine signs with exactly that one; it never falls back to another. The app sends the instance's region, except where AWS fixes one: a global service's calls go to its home region, as does WAF v2's CloudFront scope (`us-east-1`), and the page says so. Choosing a region changes only where the app calls, never the instance. | Tests: `src/engine/test/calls.test.ts` (a real emulator: what one region creates, another doesn't list; every global service's does, or is named untestable); `src/frontend/test/regions.test.ts` (home regions); the desktop smoke test (switching region) |
| 17 | A container instance's ports are published on 127.0.0.1 only, each the same inside the container and out: its own port, and the range of ten ports its resource endpoints (a function URL's, say) listen on. The container stops when the app's pipe to it closes, however the app ended; when the app starts, it removes the containers it labelled that no running app owns. The app never mounts the Docker socket into a container. A container the app didn't label is external (rule 1). | Tests: `src/engine/test/containers.test.ts` (a stand-in app killed with SIGKILL, and its container goes) |

## Words

| Don't use                     | Use instead | Why |
| ----------------------------- | ----------- | --- |
| backend, target, environment  | instance    | Vague, or clash with CDK environments |
| capability, support           | coverage    | One word for the data |
| works, partial, verified, supported (as coverage) | implemented, created | The source can't show an operation behaves correctly |
| request, response (for an operation's data) | input, output | Smithy's words; request and response mean the HTTP exchange |
| schema, type (for a Smithy shape) | shape | Smithy's word |
| app (for what a person deploys) | assembly  | "App" is AWS Emulator UI's desktop app |
| view, page (for a service's pages) | console | AWS's word; a page is one route within a console |
| section (for a group of services) | category | AWS's console calls them categories |
| resource (unqualified) | model resource, stack resource | Smithy and CloudFormation both use it |
| touched, in use, populated (for a service) | active service | One term; it reports calls, not what the service holds |
| active (alone, for a service or what it holds) | active service, or AWS's own status | AWS uses ACTIVE as a status, such as an EKS cluster's |
| outbox, mailbox, sent items (for what the engine captured) | inbox | One word for the app's list |
| intercept, hook, forwarding (for the setup on an instance) | capture | One word for the setup |
| location, zone (for a region) | region | AWS's word; an availability zone and S3's `LocationConstraint` keep their own names |
