# CloudFormation console (`cloudformation`)

Status: done (iteration 2)
Release: 1.0.1325 (researched and probed on 1.0.1296) · Category: Management & Governance ·
Custom console: Stacks (`/cloudformation/stacks`, with Create stack), a stack's page
(`/cloudformation/stacks/$stack`, tabs Events (with Failures only and the likely cause),
Resources (with construct paths and a filter), Outputs, Parameters, Template, Change sets,
Drift) and Deploy
(`/cloudformation/deploy`: choose an assembly, check it, strip its custom resources, deploy it)

## Research

### Model

95 operations, all 95 implemented (awsQuery, API 2010-05-15). The model binds no model
resources. Implemented means the release has a handler, not that it behaves like AWS: the
emulator's CloudFormation has been seen failing on custom resources and skipping them while
reporting success (CLAUDE.md, Deploying), so the probe matters more here than the coverage.

The nouns that matter for a person running the emulator locally:

- Stack: `CreateStack`, `UpdateStack`, `DeleteStack`, `DescribeStacks`, `ListStacks`,
  `UpdateTerminationProtection`, and the recovery operations `RollbackStack`,
  `ContinueUpdateRollback`, `CancelUpdateStack`
- StackEvent: `DescribeStackEvents`; the newer `DescribeEvents` ("CloudFormation events based on
  flexible query criteria") is implemented too, and worth a look in the probe
- StackResource: `ListStackResources`, `DescribeStackResources`, `DescribeStackResource` (the
  last returns a stack resource's `Metadata`, where the CDK writes `aws:cdk:path`)
- Template: `GetTemplate` (original and processed), `ValidateTemplate`, `GetTemplateSummary`
- ChangeSet: `CreateChangeSet` (`UPDATE`, `CREATE`, `IMPORT`), `DescribeChangeSet` (with
  `IncludePropertyValues` for before and after values), `ExecuteChangeSet`, `DeleteChangeSet`,
  `ListChangeSets`
- Export: `ListExports`, `ListImports`
- Drift: `DetectStackDrift`, `DescribeStackDriftDetectionStatus`, `DescribeStackResourceDrifts`,
  `DetectStackResourceDrift`

The rest is production or registry machinery: StackSets and stack instances (18 operations),
the extension registry (types, type policies, publishers, 19), Hooks, Organizations access,
resource scans, generated templates, stack refactors, stack aliases (`SetAlias`,
`RemoveAlias`), stack policies, `EstimateTemplateCost`, `DescribeAccountLimits`,
`SignalResource` and `RecordHandlerProgress`.

Resource types: the release recognises 877 types and creates 639 (from the 1.0.1325 catalog),
which is what the Deploy page and the completeness banner check against. Of CloudFormation's own:
`AWS::CloudFormation::Stack` (nested stacks), `WaitConditionHandle`, `CustomResource`,
`GuardHook` and `LambdaHook` are created; `WaitCondition`, `Macro`, `StackSet`,
`TypeActivation`, `Publisher` and the type and hook version types are not.
`AWS::CloudFormation::CustomResource` counts as created (the extractor counts a type the
provisioner names in code, a heuristic), yet the Deploy page treats every custom resource as
something the emulator can't run yet, which stays the safe reading until the probe says
otherwise. `AWS::CDK::Metadata`, in every CDK
template, is created.

No operation a console would want is not implemented.

### Console before iteration 2

What it does today (`src/frontend/src/features/cloudformation/`, `src/api/cloudformation/`,
3,000 lines):

- **Stacks** lists every stack (ListStacks, paged) with name, status, created, updated and
  description, a "Show deleted stacks" switch and a delete button per row; polls while any
  stack is settling. **Create stack** is a dialog: a name, a template typed or pasted into a
  text box (starting from an SQS and SNS starter template), ValidateTemplate to fill in its
  parameters and capabilities, and a preview of which of its resource types the release
  doesn't create.
- **A stack's page**: name, status badge, status reason, description, ID, Delete (with
  RetainResources after a `DELETE_FAILED`), and a completeness banner on a stack that claims
  success: the template's stack resources missing from the stack, and the stack resources whose
  type the release doesn't create. Tabs:
  - Events: one flat table, newest first (time, logical ID, type, status, reason); polled while
    settling.
  - Resources: logical ID, physical ID, type, coverage, status and reason; a physical ID opens
    the app's page for 10 resource types (SQS queue, SNS topic, S3 bucket, Lambda function, KMS
    key, log group, IAM role and user, event bus, ECR repository).
  - Outputs (key, value, description, export name) and Parameters (key, value).
  - Template: the original, and the processed one when it differs.
  - Change sets: create one from an edited copy of the stack's template, list them, open one
    to see its changes (action, logical and physical ID, type, replacement, changed
    attributes), execute or delete it.
  - Drift: detect drift, then each checked stack resource's differences (path, expected, actual).
- **Deploy**: choose an assembly folder, see its count of stack resources, those of types the
  release doesn't create and its custom resources; strip them into a new folder; Deploy (every
  stack in the assembly), with the toolkit's progress as a raw log, a confirm step before
  updating stacks that exist, and the result: each stack's outputs, and the logical IDs to
  check by hand.

What's missing or awkward, against the use cases below:

- **Resources link to too few consoles.** 15 more resource types have a page in the app and
  aren't linked: ACM certificates, API Gateway v2 APIs, CloudFront distributions, functions and
  key value stores, CloudWatch alarms, Cognito user pools, IAM managed policies, RDS instances,
  Route 53 hosted zones, Secrets Manager secrets, SES identities, VPCs, security groups, WAF
  web ACLs. A type with no custom page doesn't fall back to its service's generic console. A
  nested stack (`AWS::CloudFormation::Stack`) doesn't open its own stack page.
- **No CDK construct paths.** A CDK stack's logical IDs are hashes (`MyQueueE6CA6235`); the
  template's `aws:cdk:path` metadata names the construct (`App/Orders/Queue/Resource`), and the
  engine's assembly check already reads it, but the stack page never shows it.
- **Events are one flat list.** No grouping by operation (each create, update or delete shares
  a `ClientRequestToken`), no "failures only" filter, nothing points at the first failure,
  which is usually the cause; a stack with several updates shows hundreds of rows.
- **Nested stacks are flat.** The list doesn't mark a nested stack or group it under its root;
  `ParentId` and `RootId` aren't read.
- **No exports page.** `ListExports` and `ListImports` aren't called, so a person can't see
  what a stack exports, or why a delete fails on an export in use.
- **Outputs have no copy buttons**, though copying a queue URL or an API endpoint into a test
  is the most common thing done with them.
- **Stack info is thin.** Tags, termination protection, capabilities, rollback settings,
  parent and root stack aren't shown; termination protection can't be turned off, so a stack
  created with it can't be deleted from the app.
- **No recovery actions.** A stack in `UPDATE_ROLLBACK_FAILED` or `CREATE_FAILED` can only be
  deleted: no RollbackStack, ContinueUpdateRollback or CancelUpdateStack. Create stack has no
  failure option (`OnFailure`, `DisableRollback`), which is what makes a failed create
  debuggable.
- **Create stack takes only typed text**: no template file, no tags.
- **Change sets show no property values** (`IncludePropertyValues`), so "Modify" says what
  changes but not from what to what.
- **Stacks can't be filtered or searched**, and there is no way to delete several at once to
  reset an instance.
- **Deploy page:**
  - It deploys every stack in the assembly; there is no choice of stacks and no preview of what
    would change (the toolkit's diff) before an update, only a yes or no to "update existing
    stacks".
  - The strip report is thrown away: Outputs dropped because they read a stripped custom
    resource, and custom resources kept, never show; nor can a person keep one (the engine's
    `keep`, since removed: a blocked strip now only fails with its message).
  - Progress is the toolkit's raw text; the result doesn't link to the stacks it deployed, and
    lists the stack resources to check as one sentence of logical IDs, without their stack or
    type.
  - The chosen assembly is forgotten when the page is left, so redeploying after a new
    `cdk synth` means choosing the folder again.
  - Deploy and Stacks are separate pages; after a deploy the person finds the stack by hand.
  - No way to delete the stacks an assembly deployed (the toolkit's destroy).

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's toolkit calls, since a
deployment is how most stacks reach this person's instance.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| DescribeStacks | 1,352 | 15,808 |
| DeleteStack | 476 | 9,696 |
| GetTemplate | 466 (inflated: SES has a `GetTemplateCommand` too) | |
| CreateStack | 413 | 13,696 |
| UpdateStack | 372 | |
| ListStackResources | 301 | 1,552 |
| ListStacks | 298 | 2,532 |
| DescribeStackResources | 269 | 2,076 |
| DescribeStackEvents | 246 | 1,842 |
| CreateChangeSet | 235 | |
| ListExports | 211 | 4,512 |
| DescribeChangeSet | 204 | |
| ExecuteChangeSet | 167 | |
| DescribeStackResource | 102 | |
| ValidateTemplate | 87 | |
| DetectStackDrift | 81 | |
| GetTemplateSummary | 69 | |

Counts are GitHub's estimates, with forks, vendored code and tests. The Python counts for
`create_stack` and `delete_stack` are inflated by OpenStack Heat clients, which use the same
names. The TypeScript counts are low beside other services because most people never call
CloudFormation themselves: the CDK, SAM or the CLI does.

- **AWS's SDK code examples** list 14 actions (CancelUpdateStack, ContinueUpdateRollback,
  CreateStack, DeleteStack, DescribeStackEvents, DescribeStackResource, DescribeStackResources,
  DescribeStacks, EstimateTemplateCost, GetTemplate, ListStackResources, ListStacks,
  UpdateStack, ValidateTemplate) and a "Creating your first infrastructure stack" scenario.
  [code library](https://docs.aws.amazon.com/code-library/latest/ug/cloudformation_code_examples.html)
- **The CDK:** the toolkit "uses CloudFormation change sets by default" to deploy
  ([toolkit actions](https://docs.aws.amazon.com/cdk/v2/guide/toolkit-library-actions.html)),
  so a deployment creates, describes and executes a change set and follows the stack's events;
  `cdk diff` creates a read-only change set, or compares templates with GetTemplate
  ([cdk diff](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-diff.html)). The toolkit
  also offers list, rollback, destroy, refactor and drift; watch and hotswap need a synth,
  which AWS Emulator UI never does (ontology rule 7). What a CDK app puts in its templates: nested
  stacks (`NestedStack`), `Fn::ImportValue` across stacks (exports), `AWS::CDK::Metadata`, an
  `aws:cdk:path` on every stack resource, and custom resources for anything the CloudFormation
  resource types can't do (`BucketDeployment`, `autoDeleteObjects`, `AwsCustomResource`, log
  retention).

Tiers:

- **Core:** DescribeStacks, ListStacks, DescribeStackEvents, ListStackResources (or
  DescribeStackResources), GetTemplate, DeleteStack, CreateStack; and the change set
  operations the CDK's deployments use (CreateChangeSet, DescribeChangeSet, ExecuteChangeSet),
  which the person sees as a deployment rather than calls. The top of every count, the SDK
  examples, and everything a deployment does.
- **Common:** ListExports and ListImports (cross-stack references; 211 and 4,512),
  ValidateTemplate and GetTemplateSummary (before a create), UpdateStack, ListChangeSets and
  DeleteChangeSet, DescribeStackResource (a stack resource's metadata), the recovery operations
  RollbackStack, ContinueUpdateRollback and CancelUpdateStack (in AWS's examples; a failed
  deployment is common locally), UpdateTerminationProtection, drift detection (81, but cheap
  to show and it answers "did my code change what the stack made?").
- **Rare or production-only:** StackSets and stack instances (multi-account), the extension
  registry, Hooks, Organizations access, resource scans and generated templates (importing
  existing accounts), stack refactors, aliases, stack policies, EstimateTemplateCost (no
  bill locally), DescribeAccountLimits, SignalResource (the release doesn't create
  `WaitCondition`), RecordHandlerProgress. Each stays reachable from the generic console.

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a deployment created: every stack resource with its physical ID, open each in its
   own service's console, and know which ones the release didn't create or skipped while
   reporting success.
2. Find why a deployment failed: the first failed event of the latest operation and its
   reason, without reading hundreds of older events; then fix and retry, roll back, or delete.
3. Read outputs to wire up a test or the app: a queue URL, an API endpoint, a table name;
   copy them, and see what other stacks import.
4. Redeploy after `cdk synth`: deploy the same assembly again, see what would change first,
   then confirm the update.
5. Reset state: delete a stack, several stacks, or everything an assembly deployed; clear a
   failed or `ROLLBACK_COMPLETE` stack so the name can be used again; get past a
   `DELETE_FAILED` by retaining what won't delete.
6. Map CDK constructs to what exists: find "the Orders queue" among hashed logical IDs, by its
   construct path, and walk from a root stack into its nested stacks.
7. Try a template by hand: paste or open a small template to see whether the release creates a
   resource type and with which properties.
8. Check drift: see whether the app's code, or a hand edit in another console, changed what
   the stack created.

### How AWS presents it

Researched 2026-12-18 from the CloudFormation user guide; items marked (unverified) come from
general knowledge of the console, not from a page read. Web search was used up this session,
so only known pages were fetched.

- **Navigation:** Stacks, Exports, and a stack's page by name; a deleted stack is found with
  the Stacks page's **Filter status**. A nested stack shows **NESTED** above its name; its
  Stack info names its **Root stack**, and a root stack's nested stacks are its stack resources of
  type `AWS::CloudFormation::Stack`.
  [view stack data](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/cfn-console-view-stack-data-resources.html),
  [nested stacks](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-nested-stacks.html)
- **A stack's tabs:** Stack info (overview: name, ID, root stack, IAM role, status, drift
  status, termination protection; tags; stack policy; rollback configuration; notification
  options), Events, Resources, Outputs, Parameters (with resolved values for SSM parameters),
  Template (original and processed, for macros), Change sets, Git sync. The Stacks list's
  columns (name, status, created time, description) and the Delete, Update and "Stack actions"
  buttons are (unverified).
- **Events:** newest first, refreshed every minute with a **New events available** badge;
  "Events from one operation share a client request token". A failed stack's Events tab has
  **Detect root cause**, which labels the likely cause's status "Likely root cause" and can
  link to the CloudTrail event behind it (not for nested stacks).
  [view-stack-events](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/view-stack-events.html),
  [root cause](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/determine-root-cause-for-stack-failures.html)
- **Create stack** is a wizard: template (S3 URL, upload a file, or template studio), name and
  parameters, stack options (tags, IAM role, failure options, Express mode, stack policy,
  rollback alarms, SNS notifications, timeout, termination protection), capabilities
  acknowledgement, review; "Create change set" from the review creates the stack in
  `REVIEW_IN_PROGRESS` instead.
  [create stack](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/cfn-console-create-stack.html)
- **Failure options:** "Preserve successfully provisioned resources" stops a failed create or
  update at `CREATE_FAILED` or `UPDATE_FAILED`; the stack then offers **Retry**, **Update** or
  **Roll back** (RollbackStack).
  [failure options](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/stack-failure-options.html)
- **A change set:** a summary, then one row per stack resource change (Add, Modify, Remove, Dynamic
  for nested stacks), filterable by type or ID; each row's **View details** opens before and
  after panes of its properties with a table of path, change type, before and after value,
  added in green, modified in blue, removed in red.
  [view change set](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-changesets-view.html)
- **Exports:** a list of export name, value and exporting stack for the region; an export's
  name opens the stacks that import it.
  [exports](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-stack-exports.html)

### How others present it

- **The CDK CLI's diff:** a tree per stack with `[+]`, `[-]` and `[~]` per stack resource and
  property, from a read-only change set (accurate replacements) or a template comparison;
  `--security-only` for broadened IAM changes. Worth taking: a preview grouped by stack, before
  "Update existing stacks".
  [cdk diff](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-diff.html)
- **The CDK toolkit library:** list (stacks and dependencies, with status), deploy, rollback,
  destroy, each with a stack selection; all callable from an assembly without a synth. Worth
  taking: choose stacks; destroy what an assembly deployed; roll back a failed one.
  [toolkit actions](https://docs.aws.amazon.com/cdk/v2/guide/toolkit-library-actions.html)
- **AWS Toolkit for VS Code's CDK Explorer** (preview): "visualize the stacks and resources
  that are defined in AWS CDK constructs" as a tree of constructs. Worth taking: the construct
  tree, so a person finds stack resources by the names in their code. Whether it reads `tree.json`
  is (unverified).
  [cdk-explorer](https://docs.aws.amazon.com/toolkit-for-vscode/latest/userguide/cdk-explorer.html)
- **Azure Resource Manager:** a deployment's history page with a summary, a correlation ID
  that ties its operations together, and **Operation details** with the error of the step that
  failed; **what-if** lists each Azure resource as Create, Delete, Modify, NoChange or Ignore with
  `+`, `-` and `~` per property path. Worth taking: one deployment as a unit with its
  operations; a what-if preview.
  [deployment history](https://learn.microsoft.com/en-us/azure/azure-resource-manager/templates/deployment-history),
  [what-if](https://learn.microsoft.com/en-us/azure/azure-resource-manager/templates/deploy-what-if)
- **Google Cloud Infrastructure Manager:** deployments with revisions, each with a state
  (the page read documents only `gcloud`; the console's pages are unverified). Worth taking:
  each deployment as a revision of the stack.
  [view deployments](https://docs.cloud.google.com/infrastructure-manager/docs/view-deployments)
- **LocalStack's web app:** a CloudFormation page that creates a stack from a template file or
  URL with parameters, shows status and stack resources, and deletes; by default its engine ignores
  a resource type it can't deploy and resolves references to it as `unknown`, so it too can
  report success without the stack resource. Worth taking: nothing beyond what AWS Emulator UI has; its
  silent skipping is why AWS Emulator UI's completeness banner matters.
  [LocalStack CloudFormation](https://docs.localstack.cloud/aws/services/cloudformation/)
- **Pulumi Cloud:** stacks with Overview and README tabs, outputs shown (secrets masked),
  grouping by tag. Its graph of stack resources and update history weren't on the page read
  (unverified). [stacks](https://www.pulumi.com/docs/pulumi-cloud/projects-and-stacks/)

Not read from a page: the AWS console's list columns and action menus; the CDK Explorer's
data source; Pulumi's and Google Cloud's pages of deployed resources and history.

Ideas ranked for a person running the emulator locally:

1. Every stack resource opens its own console: the 25 types with a page, nested stacks to
   their stack page, and any other type to its service's generic console (new; AWS links
   physical IDs to its consoles (unverified)).
2. Show the construct path beside the logical ID, and optionally a tree by construct path
   (VS Code's CDK Explorer); search stack resources by it.
3. Events grouped by operation (client request token), newest operation open, a "failures
   only" switch, and the first failure of a failed operation marked as the likely cause (AWS's
   Detect root cause, Azure's operation details).
4. A deployment preview before updating: per stack, each stack resource as add, modify (with
   replacement) or remove (the toolkit's diff, Azure's what-if), and a choice of stacks.
5. Deploy's result links to each deployed stack's page, shows the strip report, and keeps the
   assembly chosen for a quick redeploy; "Delete these stacks" for the assembly (toolkit
   destroy).
6. An Exports page, with the stacks importing each (AWS), and copy buttons on outputs.
7. Recovery: create with "keep what succeeded" (`DisableRollback`), then Retry, Roll back
   (RollbackStack) or Continue rollback (ContinueUpdateRollback) on a failed stack (AWS); turn
   termination protection off.
8. Nested stacks under their root in the Stacks list, marked as nested (AWS); a filter by name
   and status; delete several stacks at once.
9. Property values in a change set's changes, before and after (AWS's View details).
10. Create stack from a template file, with tags (AWS, LocalStack).

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- ValidateTemplate and GetTemplateSummary as AWS (CAPABILITY_IAM with its reason, the resource
  types); CreateStack without the capability is `InsufficientCapabilitiesException`.
- DescribeStacks has outputs with export names, tags, termination protection, drift
  information. **Events come newest first, every event of one operation sharing its
  ClientRequestToken**; 27 events came in one page.
- Physical IDs as AWS: a queue's URL, a topic's ARN, a parameter's name; the template keeps
  `aws:cdk:path` metadata; every stack resource exists in its own service.
- Exports and imports; `No updates are to be performed.`; change sets with Modify, Replacement
  and Remove and before and after values; execution leaves ListChangeSets; drift detection
  finds an out-of-band change (expected 30, actual 99).
- A failing create rolls back (ROLLBACK_COMPLETE; the good resource deleted). With
  `--on-failure DO_NOTHING` the stack didn't stay to roll back by hand. **A custom resource with
  no provider rolled back** here, unlike the skip seen before.
- A nested stack from an S3 template is created; its resource's physical ID is a stack ARN.
- Termination protection refuses DeleteStack; an imported export didn't block deleting.

What the probe should look for, from the model and AWS's docs:

- Whether every stack resource a `CREATE_COMPLETE` stack lists exists in its own service, with the
  template's properties; and whether a stack resource of a type the release doesn't create fails,
  or is skipped while the stack reports success.
- A custom resource whose provider doesn't exist: AWS fails the create and rolls back. Note
  whether the release fails, skips it, or leaves the stack in progress.
- Events: newest first, one `ClientRequestToken` per operation (the grouping idea depends on
  it), a `ResourceStatusReason` on each failure, paging at 100 with `NextToken`.
- Physical IDs as AWS documents them (a queue's URL, a topic's ARN, a parameter's name): the
  links to other consoles depend on them. `DescribeStackResource` returning `Metadata` with
  `aws:cdk:path`.
- Capabilities: CreateStack without `CAPABILITY_IAM` refused; ValidateTemplate naming it.
- Conditions, parameters with defaults and `UsePreviousValue`, `Fn::GetAtt`, exports and
  `Fn::ImportValue`; ListExports and ListImports.
- UpdateStack with nothing to change: AWS answers `ValidationError` "No updates are to be
  performed."
- Change sets: `UPDATE` and `CREATE` (`REVIEW_IN_PROGRESS`), `IncludePropertyValues`
  (before and after contexts), Modify with `Replacement`, Remove; an executed change set
  leaves ListChangeSets.
- Failure: a failed create rolls back to `ROLLBACK_COMPLETE`; with `OnFailure DO_NOTHING` it
  stops at `CREATE_FAILED`, and RollbackStack finishes it.
- Drift after an out-of-band change: `DRIFTED`, the property's expected and actual values.
- Nested stacks: which `TemplateURL` forms the release accepts, and `ParentId` and `RootId` on
  the child.
- Delete: refused while termination protection is on; `DELETE_FAILED` while another stack
  imports an export; a deleted stack readable by its ID, not by its name, and listed by
  ListStacks with `DELETE_COMPLETE`; its stack resources gone from their services.
- Templates: `GetTemplate`'s `StagesAvailable` and the processed stage.

The probe script, to run on this release and again on a new one:

```sh
#!/usr/bin/env bash
# Probes CloudFormation on a throwaway emulator: the core and common operations
# in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-cloudformation.sh
set -uo pipefail

tmp="$(mktemp -d)"
cfn() { aws cloudformation "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }

# Polls DescribeStacks until the stack leaves *_IN_PROGRESS (or 60 tries), then
# prints its status. AWS's own waiters poll every 30 seconds, too slow here.
settle() {
  local stack="$1" status
  for _ in $(seq 1 60); do
    status="$(aws cloudformation describe-stacks --stack-name "$stack" \
      --query 'Stacks[0].StackStatus' --output text 2>&1)"
    case "$status" in *_IN_PROGRESS) sleep 1 ;; *) break ;; esac
  done
  echo "$stack: $status"
}

cat >"$tmp/app.yaml" <<'YAML'
AWSTemplateFormatVersion: "2010-09-09"
Description: Probe stack.
Parameters:
  Visibility:
    Type: Number
    Default: 30
  WithTopic:
    Type: String
    AllowedValues: ["yes", "no"]
    Default: "yes"
Conditions:
  MakeTopic: !Equals [!Ref WithTopic, "yes"]
Resources:
  Queue:
    Type: AWS::SQS::Queue
    Properties:
      VisibilityTimeout: !Ref Visibility
    Metadata:
      aws:cdk:path: Probe/Queue/Resource
  Topic:
    Type: AWS::SNS::Topic
    Condition: MakeTopic
  Param:
    Type: AWS::SSM::Parameter
    Properties:
      Type: String
      Value: !GetAtt Queue.Arn
  Role:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Principal: { Service: lambda.amazonaws.com }
            Action: sts:AssumeRole
Outputs:
  QueueUrl:
    Value: !Ref Queue
    Export: { Name: probe-queue-url }
  ParamName:
    Value: !Ref Param
YAML

step "ValidateTemplate: parameters, capabilities, description"
cfn validate-template --template-body "file://$tmp/app.yaml"
check "Capabilities lists CAPABILITY_IAM with a CapabilitiesReason (the template has a Role)"

step "GetTemplateSummary: resource types, parameters, metadata"
cfn get-template-summary --template-body "file://$tmp/app.yaml"
check "ResourceTypes lists the four types; DeclaredTransforms is empty"

step "CreateStack without CAPABILITY_IAM (AWS: InsufficientCapabilitiesException)"
cfn create-stack --stack-name probe --template-body "file://$tmp/app.yaml"

step "CreateStack with CAPABILITY_IAM, tags and termination protection"
cfn create-stack --stack-name probe --template-body "file://$tmp/app.yaml" \
  --capabilities CAPABILITY_IAM --tags Key=env,Value=probe --enable-termination-protection
settle probe

step "DescribeStacks: status, outputs, parameters, tags, capabilities, drift"
cfn describe-stacks --stack-name probe
check "Outputs carry ExportName; Tags, EnableTerminationProtection and DriftInformation are set"

step "ListStacks with a status filter"
cfn list-stacks --stack-status-filter CREATE_COMPLETE \
  --query 'StackSummaries[].[StackName,StackStatus,ParentId,RootId]'

step "DescribeStackEvents: newest first, one ClientRequestToken per operation"
cfn describe-stack-events --stack-name probe \
  --query 'StackEvents[].[Timestamp,LogicalResourceId,ResourceStatus,ClientRequestToken]'
check "The newest event is the stack's own CREATE_COMPLETE; IN_PROGRESS and COMPLETE per resource"

step "ListStackResources, DescribeStackResources, DescribeStackResource (metadata)"
cfn list-stack-resources --stack-name probe \
  --query 'StackResourceSummaries[].[LogicalResourceId,PhysicalResourceId,ResourceType,
    ResourceStatus]'
cfn describe-stack-resources --stack-name probe --query 'StackResources[].LogicalResourceId'
cfn describe-stack-resource --stack-name probe --logical-resource-id Queue \
  --query 'StackResourceDetail.[PhysicalResourceId,Metadata]'
check "Queue's physical ID is its URL, Topic's its ARN, Param's its name"
check "Queue's Metadata holds the aws:cdk:path"

step "The resources exist in their own services"
url="$(aws cloudformation describe-stacks --stack-name probe --output text \
  --query "Stacks[0].Outputs[?OutputKey=='QueueUrl'].OutputValue")"
aws sqs get-queue-attributes --queue-url "$url" --attribute-names VisibilityTimeout --output json
aws ssm get-parameter --name "$(aws cloudformation describe-stack-resource --stack-name probe \
  --logical-resource-id Param --query StackResourceDetail.PhysicalResourceId --output text)" \
  --output json
aws sns list-topics --output json
check "Every resource the stack lists exists, with the template's properties"

step "GetTemplate: Original and Processed stages"
cfn get-template --stack-name probe --template-stage Original --query 'StagesAvailable'
cfn get-template --stack-name probe --template-stage Processed | head -c 300; echo

step "A second stack imports the export; ListExports and ListImports"
cat >"$tmp/importer.yaml" <<'YAML'
Resources:
  Param:
    Type: AWS::SSM::Parameter
    Properties:
      Type: String
      Value: !ImportValue probe-queue-url
YAML
cfn create-stack --stack-name probe-importer --template-body "file://$tmp/importer.yaml"
settle probe-importer
cfn list-exports
cfn list-imports --export-name probe-queue-url
check "ListImports names probe-importer"

step "UpdateStack with no changes (AWS: ValidationError 'No updates are to be performed.')"
cfn update-stack --stack-name probe --use-previous-template --capabilities CAPABILITY_IAM \
  --parameters ParameterKey=Visibility,UsePreviousValue=true \
  ParameterKey=WithTopic,UsePreviousValue=true

step "CreateChangeSet (UPDATE): new visibility, no topic; DescribeChangeSet with property values"
cfn create-change-set --stack-name probe --change-set-name drop-topic --use-previous-template \
  --capabilities CAPABILITY_IAM --include-nested-stacks \
  --parameters ParameterKey=Visibility,ParameterValue=60 ParameterKey=WithTopic,ParameterValue=no
sleep 3
cfn describe-change-set --stack-name probe --change-set-name drop-topic --include-property-values
check "Status CREATE_COMPLETE, ExecutionStatus AVAILABLE"
check "Queue: Modify, Replacement False; Topic: Remove"
check "BeforeContext and AfterContext show VisibilityTimeout 30 then 60"
cfn list-change-sets --stack-name probe

step "ExecuteChangeSet, then the stack and its resources"
cfn execute-change-set --stack-name probe --change-set-name drop-topic
settle probe
cfn list-stack-resources --stack-name probe \
  --query 'StackResourceSummaries[].[LogicalResourceId,ResourceStatus]'
aws sqs get-queue-attributes --queue-url "$url" --attribute-names VisibilityTimeout --output json
cfn list-change-sets --stack-name probe
check "UPDATE_COMPLETE; Topic gone from the stack and from SNS; the queue's visibility is 60"
check "The executed change set leaves ListChangeSets"

step "UpdateStack with a new template body (direct update)"
sed 's/Description: Probe stack./Description: Updated./' "$tmp/app.yaml" >"$tmp/app2.yaml"
cfn update-stack --stack-name probe --template-body "file://$tmp/app2.yaml" \
  --capabilities CAPABILITY_IAM --parameters ParameterKey=WithTopic,ParameterValue=no
settle probe

step "Drift: change the queue out of band, then DetectStackDrift"
aws sqs set-queue-attributes --queue-url "$url" --attributes VisibilityTimeout=99
id="$(aws cloudformation detect-stack-drift --stack-name probe --query StackDriftDetectionId \
  --output text)"
sleep 3
cfn describe-stack-drift-detection-status --stack-drift-detection-id "$id"
cfn describe-stack-resource-drifts --stack-name probe
check "StackDriftStatus DRIFTED; Queue MODIFIED, VisibilityTimeout expected 30, actual 99"
check "(30: the direct update above left Visibility at its default)"

step "CreateChangeSet of type CREATE for a new stack (REVIEW_IN_PROGRESS)"
cfn create-change-set --stack-name probe-new --change-set-name first --change-set-type CREATE \
  --template-body "file://$tmp/importer.yaml"
sleep 3
cfn describe-stacks --stack-name probe-new --query 'Stacks[0].StackStatus'
cfn delete-change-set --stack-name probe-new --change-set-name first
cfn delete-stack --stack-name probe-new

step "A failing create rolls back (an SSM parameter with an invalid type)"
cat >"$tmp/bad.yaml" <<'YAML'
Resources:
  Good:
    Type: AWS::SQS::Queue
  Bad:
    Type: AWS::SSM::Parameter
    Properties:
      Type: NotAType
      Value: x
YAML
cfn create-stack --stack-name probe-bad --template-body "file://$tmp/bad.yaml"
settle probe-bad
cfn describe-stack-events --stack-name probe-bad \
  --query 'StackEvents[].[LogicalResourceId,ResourceStatus,ResourceStatusReason]'
check "ROLLBACK_COMPLETE; Bad CREATE_FAILED with a reason; Good created, then DELETE_COMPLETE"

step "The same with --on-failure DO_NOTHING, then RollbackStack"
cfn delete-stack --stack-name probe-bad
settle probe-bad
cfn create-stack --stack-name probe-bad2 --template-body "file://$tmp/bad.yaml" \
  --on-failure DO_NOTHING
settle probe-bad2
cfn rollback-stack --stack-name probe-bad2
settle probe-bad2
check "CREATE_FAILED with Good kept; RollbackStack ends in ROLLBACK_COMPLETE (AWS docs)"
cfn delete-stack --stack-name probe-bad2

step "A custom resource whose provider doesn't exist"
cat >"$tmp/custom.yaml" <<'YAML'
Resources:
  Custom:
    Type: Custom::Probe
    Properties:
      ServiceToken: arn:aws:lambda:us-east-1:000000000000:function:nope
YAML
cfn create-stack --stack-name probe-custom --template-body "file://$tmp/custom.yaml"
settle probe-custom
cfn list-stack-resources --stack-name probe-custom \
  --query 'StackResourceSummaries[].[LogicalResourceId,ResourceStatus,ResourceStatusReason]'
check "AWS: CREATE_FAILED and a rollback. Note whether the release fails, skips it, or hangs"
cfn delete-stack --stack-name probe-custom

step "A nested stack from an S3 template; ParentId and RootId"
aws s3api create-bucket --bucket probe-templates --output json >/dev/null
aws s3 cp "$tmp/importer.yaml" s3://probe-templates/child.yaml >/dev/null
cat >"$tmp/parent.yaml" <<YAML
Resources:
  Child:
    Type: AWS::CloudFormation::Stack
    Properties:
      TemplateURL: ${EMULATOR_ENDPOINT}/probe-templates/child.yaml
YAML
cfn create-stack --stack-name probe-parent --template-body "file://$tmp/parent.yaml"
settle probe-parent
cfn list-stacks --query 'StackSummaries[?ParentId!=null].[StackName,StackStatus,ParentId,RootId]'
check "The child stack lists with ParentId and RootId; the parent's Child resource is its ARN"
check "Note which TemplateURL forms the release accepts (instance URL, s3.amazonaws.com URL)"

step "DescribeStackEvents pagination"
page="$(aws cloudformation describe-stack-events --stack-name probe --no-paginate --output json)"
echo "$page" | jq '{events: (.StackEvents | length), NextToken}'
check "AWS returns up to 100 events a page with a NextToken"

step "DeleteStack while protected (AWS: ValidationError), then while its export is imported"
cfn delete-stack --stack-name probe
sleep 1
cfn describe-stacks --stack-name probe --query 'Stacks[0].StackStatus'
cfn update-termination-protection --stack-name probe --no-enable-termination-protection
cfn delete-stack --stack-name probe
settle probe
check "AWS: DELETE_FAILED, as probe-importer still imports probe-queue-url"

step "Delete everything; deleted stacks stay readable by ID"
for s in probe-importer probe probe-parent; do cfn delete-stack --stack-name "$s"; settle "$s"; done
cfn list-stacks --stack-status-filter DELETE_COMPLETE --query 'StackSummaries[].[StackName,StackId]'
sid="$(aws cloudformation list-stacks --stack-status-filter DELETE_COMPLETE --output text \
  --query "StackSummaries[?StackName=='probe'] | [0].StackId")"
cfn describe-stacks --stack-name "$sid" --query 'Stacks[0].StackStatus'
cfn describe-stack-events --stack-name "$sid" --query 'length(StackEvents)'
cfn describe-stacks --stack-name probe
check "By name: 'Stack with id probe does not exist'; by ID: DELETE_COMPLETE"
aws sqs list-queues --output json
check "The stack's queue, parameter and role are gone from their services"
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** as now. DescribeStackEvents' ClientRequestToken and GetTemplate's `aws:cdk:path`
  metadata, now read.
- **Left out:** a deployment preview (the toolkit's diff), Deploy's results linked, an Exports
  page, recovery (RollbackStack, ContinueUpdateRollback), nested stacks under their root, a
  change set's property values, create from a file. Next iterations.

### Workflows

- Find why a deployment failed: Failures only, and the latest operation's first failure marked
  as the likely cause, on the Events tab.
- Go from a stack resource to its own page: 13 more types open their console's page (nested
  stacks, secrets, VPCs, security groups, zones, user pools, certificates, HTTP APIs, alarms,
  DB instances, distributions, trails, email identities).
- Find a stack resource by its CDK construct path, logical ID, type or physical ID.
- Copy an output's value.

### Layouts

A. **The stack page's tabs, extended (recommended).** Events gain the switch and the cause;
   Resources gain construct paths and a filter; Outputs gain copy.

B. **Events grouped by operation**, each collapsible (Azure's operation details). Clearer for
   long histories, but a local stack has few operations, and the cause line covers the need.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term;
`@aws-sdk/client-cloudformation` was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/cloudformation/stack-data.ts`: construct paths from a JSON template, the stack
  resource filter, failures, and the latest operation's first failure.
- `api/cloudformation`: an event's `operation` (its ClientRequestToken). `stack-events.tsx`:
  Failures only, Likely cause. `stack-resources.tsx`: construct paths, a filter.
  `resource-pages.ts`: 13 more types. `outputs-parameters.tsx`: copy a value.
- Tests: `test/cloudformation-stack-data.test.ts`. Smoke: failures only empty, an output's copy
  button, the filter hiding the queue.

Left for the next iteration: a deployment preview; Deploy's result linked to each stack and
kept for a redeploy; an Exports page; recovery actions; nested stacks under their root; a
change set's property values.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
