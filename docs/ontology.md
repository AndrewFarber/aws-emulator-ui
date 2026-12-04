# Slipwork ontology

The terms, relationships and rules every part of Slipwork uses: the engine, the CLI, the app,
the protocol between them, docs and tests. It is binding. Code that needs a concept not here,
or a rule that doesn't fit, stops and asks for a change to this file first; a person approves
it. Don't work around it with a synonym.

Scope: local emulators. AWS is the only cloud built today, but the model names the cloud so
others can be added without renaming anything (rule 13). Real AWS and routing across products
(targets) are out of scope. So is synthesizing an infrastructure-as-code app: Slipwork deploys
an assembly that was already synthesized, and never runs the app's own code (rule 15).

## Terms

### API side: what an emulator release accepts

| Term      | Definition                                                                                   | Identity                                         |
| --------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Cloud  | Whose API is spoken. Sets the model format, the auth and the SDK                             | Lowercase name: `aws`                            |
| Service   | One API of a cloud                                                                        | Unique within its cloud. AWS: Smithy `sdkId`, lowercased, no spaces: `s3` |
| Operation | One call in a service. Has one input schema, one output schema and zero or more error schemas | `(service, name)`: `s3` + `PutObject`          |
| Schema    | Any type in the model: structure, union, list, map, string, enum, number, and so on          | The cloud's type ID. AWS: Smithy shape ID `com.amazonaws.s3#CORSRule` |
| Member    | A named field of a structure or union schema, pointing at another schema                      | `(schema, name)`                                 |
| Input     | The schema an operation takes                                                                | `com.amazonaws.s3#PutObjectRequest` (S3's own name)          |
| Output    | The schema an operation returns                                                              | `com.amazonaws.s3#PutObjectOutput`                           |
| Resource type | A type of resource the cloud's deployment service (AWS: CloudFormation) creates from a template. Every custom resource is one resource type | The cloud's type name: `AWS::S3::Bucket`. Custom resources (`Custom::*`) are all `AWS::CloudFormation::CustomResource` |

Input and output match Smithy and the AWS SDKs (`PutObjectInput` in Go). "Request" and
"response" mean only the HTTP exchange.

API-side entities belong to a release: each emulator release ships the models it accepts
(Smithy, for AWS), and Slipwork picks them up from that release automatically. There is no
shared, release-independent model. Identical schemas across releases may be stored once.

### Runtime side: what answers calls

| Term        | Definition                                                                           | Identity                                     |
| ----------- | ------------------------------------------------------------------------------------ | -------------------------------------------- |
| Product     | Software that implements one cloud's services locally                              | Lowercase name: `aws-emulator`               |
| Driver      | Slipwork's code for one product: start, attach, discover, health                      | Same as its product                          |
| Release     | One version of a product                                                              | `<product>@<version>`: `aws-emulator@1.0.1036` |
| Catalog     | Everything known about one release: its models and its coverage                       | Same as its release                          |
| Coverage    | How well one release supports one operation, or one resource type: a level plus evidence. For a service, the counts of its operations by level | `(release, service, operation)` or `(release, resource type)` |
| Instance    | One running copy of a product                                                         | `<product>:<port>`: `aws-emulator:9297`      |
| Observation | A 501 NotImplemented seen at runtime                                                  | `(release or instance, service, operation)`  |

### Deployment side: what a person deploys onto an instance

| Term      | Definition                                                                                   | Identity                                         |
| --------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Assembly  | A synthesized infrastructure-as-code app: its stacks' templates, the assets they need and the order to deploy them in. AWS: a CDK cloud assembly (`cdk.out`, read through its `manifest.json`). Stripping one writes a new assembly | Its folder's absolute path, on the person's machine |
| Template  | What the deployment service creates one stack from: its resources, parameters and outputs. AWS: a CloudFormation template | `(assembly, file)`, relative to the assembly: `SampleStack.template.json` |
| Asset     | A file or folder a template needs on the instance before its stack can deploy, such as a Lambda function's code. AWS: published to the bootstrap's S3 bucket, zipped when it's a folder. Container image assets are out of scope (they need Docker) | `(assembly, asset ID)`. AWS: the manifest's asset hash |
| Bootstrap | The resources an instance needs before any assembly can deploy onto it: where assets go, and what templates check for. AWS: the CDK bootstrap's S3 bucket and its SSM version parameter, for the default qualifier `hnb659fds` | `(instance, qualifier)`                         |
| Stack     | A named set of resources the deployment service manages together on one instance, created from one template. An assembly declares its stacks; a deployment creates or updates them | `(instance, stack name)`: `aws-emulator:9297` + `SampleStack` |
| Resource  | One thing a stack created, of one resource type. The physical ID is the name the service gave it (a bucket's name, a queue's URL) | `(instance, stack name, logical ID)`            |

### Interaction: exists for one request or one run

| Term     | Definition                                   | Identity                                  |
| -------- | -------------------------------------------- | ----------------------------------------- |
| Call     | One operation sent to one instance           | `(instance, service, operation, input)`   |
| Result   | A call's output                              | Per call                                  |
| Error    | A failure, with a kind                       | Kind, from the closed set below           |
| Log line | A line of output from a managed instance     | `(instance, epoch, seq)`                  |
| Deployment | One run that bootstraps an instance if it needs it, publishes an assembly's assets, then creates or updates the assembly's stacks in order, through calls | `(instance, assembly, start time)` |

### Slipwork itself

| Term   | Definition                                                                   |
| ------ | ---------------------------------------------------------------------------- |
| Engine | Slipwork's Go core (`src/engine`, binary `slipwork-engine`). Never something that answers AWS calls |
| CLI    | The developer command line (`src/cli`, binary `slipwork`)                    |
| App    | The Electron desktop app (`src/desktop`, `src/frontend`)                     |

## Relationships

```
Cloud    1 ── n     Product
Product  1 ── 1     Driver
Product  1 ── n     Release
Release  1 ── 0..1  Catalog
Catalog  1 ── n     Service ── n Operation ── input, output, errors ──> Schema
Schema   1 ── n     Member ──> Schema
Catalog  1 ── n     Coverage ── 1 Operation (in the same catalog)
Catalog  1 ── n     Coverage ── 1 Resource type
Product  1 ── n     Instance
Instance n ── 0..1  Release        (known, assumed, or unknown; see rule 6)
Call     n ── 1     Instance, 1 Operation
Call     ── a 501 creates ──> Observation
Assembly 1 ── n     Template, 1 ── n Asset
Template 1 ── n     Stack          (one per instance it's deployed onto)
Instance 1 ── 0..1  Bootstrap      (per qualifier)
Instance 1 ── n     Stack ── n Resource ── 1 Resource type
Deployment n ── 1   Instance, 1 Assembly
Deployment 1 ── n   Call
```

## Closed sets

Adding a value is a change to this file, never a side effect of other work.

| Set           | Values                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Cloud      | `aws`                                                                                                    |
| Ownership     | `managed` (Slipwork started it in this process: it stops it, captures its logs), `external` (started elsewhere: never stopped, never deployed onto) |
| Process state | `stopped`, `starting`, `running`, `stopping`, `exited` (managed instances only)                           |
| Release basis | `known` (read from the instance), `assumed` (latest release with a catalog), `unknown` (no catalog for the product) |
| Level         | `unknown`, `none`, `works`, `partial`, `verified`                                                        |
| Error kind    | `conflict`, `unavailable`, `unsupported`, `notFound`, `invalid`, `instance` (any other error the instance returned, with its error code) |
| Schema type   | `structure`, `union`, `list`, `map`, `string`, `enum`, `integer`, `long`, `double`, `boolean`, `timestamp`, `blob`, `document` |
| Member location | `body`, `header`, `query`, `uri`, `payload`                                                            |
| Deployment state | `bootstrapping`, `publishing` (assets), `deploying` (stacks), `succeeded`, `failed`. A stack's own status is the deployment service's, not a closed set here |

The app shows each level by a display label, which says what calling the operation is like. The
engine, the protocol, the CLI and all code keep the values above; only the app's text uses the labels.

| Level      | App label       |
| ---------- | --------------- |
| `verified` | Tested          |
| `works`    | Works           |
| `partial`  | Known issues    |
| `none`     | Not implemented |
| `unknown`  | No catalog      |

## Rules

Rules marked *planned* get their check with the code they govern, in the Phase 1 step that builds it. The import rules are in `.config/golangci.yml` (depguard); `just verify` runs them.

| #  | Rule | Enforced by |
| -- | ---- | ----------- |
| 1  | Only drivers touch a product's binary, run folder or health route. | depguard `process-control`: only `drivers/` import `os/exec` (tests may, to run binaries). Run folders and health routes: test (planned) |
| 2  | Only the invoker and the S3 file transfers send AWS calls. Nothing else builds an AWS SDK service client. | depguard `aws-calls` |
| 3  | Only the registry creates instances. | Unexported constructors, test (planned) |
| 4  | Never stop an external instance. Never start an instance on a busy port. | Tests: `instance/registry_test.go`, `drivers/awsemulator/driver_test.go`, `process_test.go` |
| 5  | Coverage belongs to a release, never to an instance. An instance's coverage is its release's catalog plus observations. | Types: `Coverage` has no instance field |
| 6  | An instance's release is `known` when read from the instance; otherwise `assumed`: the latest release of its product that has a catalog, always shown as assumed; otherwise `unknown`, and every level is `unknown`. | Tests: `catalog/store_test.go` (`TestResolve*`), `catalog_methods_test.go` |
| 7  | Observations are keyed by release when it is `known`, and by instance when it is `assumed` or `unknown`. | Tests: `invoke/caller_test.go`, `invoke/aws/emulator_test.go` |
| 8  | An observation only lowers a level: to `none`, or to `partial` when the 501 names a header or parameter. | Tests: `catalog/store_test.go` (`TestObservationsOnlyLowerLevels`, `TestApplyFromUnknown`) |
| 9  | Schemas, operations and services come from the release's own models. Never from another release or an outside AWS model. | Tests: `model/smithy/load_test.go` (refuses a shape outside the documents), `catalog/store_test.go` (`TestServiceComesFromTheReleaseItself`), `drivers/awsemulator/extract/extract_test.go` |
| 10 | IDs are distinct types, built and parsed only in their own package (`instance.ParseID`, `model.ParseSchemaID`). | Types, lint (planned) |
| 11 | The CLI and the app never decide support or read emulator files. They show what the engine returns. Wire types are generated, not written by hand. | Generated TS types (`typegen_test.go` fails while they are stale); depguard on `src/cli` (planned) |
| 12 | Telemetry is off for every instance Slipwork starts. | Driver test |
| 13 | Cloud-specific code (Smithy parsing, SigV4, the AWS SDK) lives only in packages named for the cloud or product, such as `clouds/aws`, `invoke/aws` and `drivers/awsemulator`. Core packages (`instance`, `model`, `catalog`, `rpc`, the engine itself) stay cloud-neutral: no core type or method mentions a cloud by name. | depguard `cloud-neutral-core` |
| 14 | A resource type's level comes from the release's own deployment-service source: `works` when the release creates it or serves it itself, `partial` while a known issue that names it is open; `none` when the release accepts it but creates nothing, or doesn't recognise it. Custom resources are `partial` while known issues about them are open, since whether one works depends on its provider. | Catalog extractor test |
| 15 | Slipwork never synthesizes an assembly or runs its code. A deployment reads only the files already in it. | depguard `process-control` (only `drivers/` run binaries) |
| 16 | An assembly's path comes only from a folder the person chose. Every method that takes one is `mainOnly`. | Tests (planned): the engine's method flags, `src/desktop` IPC |
| 17 | A deployment never writes into its assembly. | Test (planned) |
| 18 | A deployment's result lists the coverage of every resource type in its stacks below `works`, even when the deployment service reports success: the AWS Emulator's CloudFormation has reported success while skipping custom resources. | Test (planned) |
| 19 | Deploy only onto a managed instance; refuse an external one, which may hold someone else's state. On a managed instance, a deployment that would update an existing stack is destructive, and the app confirms it first; creating new stacks isn't. | Tests (planned): the deployment refuses an external instance; the method flags |
| 20 | A tool's assembly format (AWS: the CDK's manifest, asset and bootstrap conventions) lives only in packages named for it, such as `cdk/`. The core knows assemblies, stacks and deployments only in the terms above, and stays cloud-neutral (rule 13). | depguard (planned) |

## Words

Use the terms above in identifiers, protocol fields, UI copy for developers, and docs.

| Don't use        | Use instead | Why |
| ---------------- | ----------- | --- |
| backend          | instance    | Vague, and the spec uses it for data stores |
| kind             | product     | Vague. Except "error kind", the closed set above (allowed in `rpc` and the engine's error mapping) |
| target           | instance    | Routing is out of scope |
| provider         | cloud       | One word for whose API is spoken |
| environment      | instance    | Clashes with CDK environments (account plus region) |
| shape            | schema      | Except in Smithy shape IDs and the extractor's parsing code |
| payload          | schema, input, output | Reserved for the `payload` member location (Smithy `@httpPayload`) |
| request, response (for an operation's schemas) | input, output | Matches Smithy and the SDKs; request and response mean the HTTP exchange |
| capability, support (as a noun for the data) | coverage | The emulator world's term (LocalStack API coverage, moto implementation coverage) |
| version (alone, for a product version) | release | A release is product plus version |
| emulator (as a general term) | instance, product | Allowed for the AWS Emulator product (`drivers/awsemulator`) and in user-facing text |
| app, CDK app, project (for what a person deploys) | assembly | "App" is Slipwork's desktop app. Allowed for the CDK's own `cdk.json` `app` field |
| provision        | deploy, deployment | One word for creating stacks; "provisioner" stays in the extractor, which reads the release's source |
| cloud assembly   | assembly    | Allowed in user-facing text and the `cdk/` package, where it's the CDK's own name |

`test/ontology/vocabulary_test.go` enforces this table on the names declared in the domain packages (`src/engine` itself, and its `instance`, `model`, `catalog`, `invoke`, `rpc` and `clouds` packages) and in the generated protocol types. General code, such as CDK assembly handling or React providers, keeps the ordinary programming meaning of words like "target" and "provider".
