# Parameter Store console (`ssm`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Management & Governance · Custom console: Parameters (`/ssm`),
headed Parameter Store: browsed by path (`?path=`), with values in the list and a search over
every name; one parameter in a side panel (`?name=`) with its value (SecureString hidden until
Reveal), what to copy, details, history with labels and Restore, and tags; create (full form),
duplicate, edit, paste parameters, read a path as code does, and delete one, the ticked ones or
everything under a path

## Research

### Model

154 operations, 151 implemented. The model binds no model resources. The three not implemented
are Change Manager's (`StartChangeRequestExecution`, `UpdateDocumentMetadata`,
`ListDocumentMetadataHistory`, closed to new customers); none is Parameter Store's, so every
operation a Parameter Store console wants is implemented.

Parameter Store is a small part of SSM. Its nouns:

- Parameter: `PutParameter` (create, and a new version with `Overwrite`), `GetParameter`,
  `GetParameters` (up to 10 names, with `InvalidParameters`), `GetParametersByPath` (one
  level or `Recursive`, `WithDecryption`, filters, at most 10 a page), `DescribeParameters`
  (metadata only, never values; filters `Name` with `Equals`, `BeginsWith` or `Contains`,
  `Path` with `OneLevel` or `Recursive`, `Type`, `KeyId`, `Tier`, `DataType`, `Label`,
  `tag:<key>`), `DeleteParameter`, `DeleteParameters` (with `InvalidParameters`)
- ParameterHistory: `GetParameterHistory` (each version's value, description, labels, tier,
  policies, key, user)
- ParameterVersion: `LabelParameterVersion` (with `InvalidLabels`), `UnlabelParameterVersion`;
  `GetParameter` takes `name:version` or `name:label` and echoes it as `Selector`
- Tags, shared with SSM's other nouns: `AddTagsToResource`, `ListTagsForResource`,
  `RemoveTagsFromResource` with `ResourceType` `Parameter`
- Sharing an advanced parameter with other accounts: `PutResourcePolicy`,
  `GetResourcePolicies`, `DeleteResourcePolicy`, and `DescribeParameters`' `Shared`

What `PutParameter` takes beyond name, value and type: `Description`, `KeyId` (SecureString),
`AllowedPattern` (a regex the value must match), `Tags` (not with `Overwrite`), `Tier`
(`Standard`, `Advanced`, `Intelligent-Tiering`), `Policies` (expiration and notifications,
Advanced only), `DataType` (`text`, `aws:ec2:image`, …). `DescribeParameters` returns all of
these but tags and the value; the console reads only name, type, version and date today.

SSM's other nouns, out of scope for this console and reachable from the generic console:
documents, Automation executions, Run Command (commands and invocations), State Manager
associations, maintenance windows (targets, tasks, executions), OpsCenter (OpsItems, events,
related items), OpsMetadata, inventory, compliance, patch baselines and patch groups, Session
Manager sessions, hybrid activations and managed nodes, resource data syncs, service settings,
cloud connectors, just-in-time access, execution previews and the change calendar.

Resource types: `AWS::SSM::Parameter` is created, and so are `Association`, `Document`,
`MaintenanceWindow`, `MaintenanceWindowTarget`, `MaintenanceWindowTask`, `OpsItem`,
`PatchBaseline`, `ResourcePolicy` and `ServiceSetting`; `AWS::SSM::ResourceDataSync` is not
created.

### Console before iteration 1

One page, Parameters (`/ssm`), labelled "SSM" in the left panel with the heading "SSM
parameters" (CLAUDE.md calls it Parameter Store in the app; the label and heading don't yet).

- **The list:** every parameter whose name begins with the typed prefix (`DescribeParameters`
  with a `Name` `BeginsWith` filter, all pages read before showing), as a flat table: name,
  type, version, last modified. Choosing a name puts it in `?name=` and opens a side panel.
- **Create parameter:** a dialog with name, type (String, StringList, SecureString), value
  and an optional description; `Overwrite` false, so an existing name fails in the dialog.
- **The panel:** the value (a SecureString's hidden until Reveal, which calls `GetParameter`
  with decryption and keeps nothing cached), details (description, taken from the newest
  history entry; type, version, data type, last modified, ARN), the history (version, value,
  modified; SecureString values say Hidden), Edit value and Delete.
- **Edit value:** a dialog whose value starts empty, writing a new version of the same type.
- **Delete:** `ConfirmDelete`, one parameter at a time.
- **Smoke test:** creates a parameter and sees its value in the panel (`12-ssm`).

Missing or awkward, against the use cases below:

- No way to see the hierarchy: names are a flat list, the filter is only `BeginsWith`, and
  there is no `Contains` search, though AWS's console defaults to it. Paths like `/app/dev/`
  are how almost everyone names parameters.
- Values aren't in the list, so checking what a stack wrote means opening each one. No JSON
  formatting of a value, and no copy buttons (name, ARN, value, a `{{resolve:ssm:…}}`
  reference, a CLI command).
- Edit value starts empty, even for a String whose value is on screen; it can't change the
  description, and the probe must show whether an overwrite without `Description` keeps it.
  No way to change the type (the API allows it with `Overwrite`).
- The history hides labels, descriptions and who changed each version, can't reveal an older
  SecureString version, and can't restore one (write its value as a new version).
- No labels at all (`LabelParameterVersion`), and no tags.
- Create can't set the tier, data type, KMS key, allowed pattern or tags; a SecureString
  always uses the default key.
- Delete is one at a time: no selection, no "delete everything under this path"
  (`DeleteParameters`), the usual way to reset state.
- Seeding several parameters means one dialog each: no bulk create from pasted JSON or
  `.env` lines, and no "duplicate" to make a similar one.
- No way to see what code reading a path gets (`GetParametersByPath`, recursive, decrypted),
  which is how most apps load their configuration.
- The list loads every page before showing anything, which is fine at local sizes.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create and
read. The AWS SDK examples repository couldn't be read through the GitHub API from this
session (access refused), so its contents come from AWS's code library pages instead.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| GetParameter | 4,068 | 171,264 (9,168 with `WithDecryption`) |
| PutParameter | 1,136 | 11,168 |
| GetParametersByPath | 679 | 1,286 |
| GetParameters | 614 | 179,968 (1,270 with `WithDecryption`) |
| DeleteParameter | 503 | 39,872 (1,386 with `boto3` and `ssm`) |
| DescribeParameters | 249 | 1,366 |
| DeleteParameters | 124 | |
| AddTagsToResource (with `client-ssm`) | 78 | |
| GetParameterHistory | 75 | 325 |
| LabelParameterVersion | 45 | 125 |
| UnlabelParameterVersion | 22 | |

The Python names `get_parameter(`, `get_parameters(` and `delete_parameter(` are shared with
other libraries (PyTorch modules have `get_parameter`), so the narrower queries in brackets are
the better signal. CDK usage in TypeScript: `new ssm.StringParameter` 2,864,
`StringParameter.valueForStringParameter` 1,736,
`StringParameter.fromSecureStringParameterAttributes` 395. Counts are GitHub's estimates,
with forks, vendored code and tests.

- **AWS's code library:** action examples for `PutParameter`, `GetParameter`,
  `GetParameters`, `DescribeParameters`, `GetParameterHistory` and `DeleteParameter`; the
  `GetParameters` example also reads a parameter by label (`name:label`). SSM's "Learn the
  basics" scenario doesn't use Parameter Store at all (maintenance windows, documents,
  commands, OpsItems).
  [ssm_code_examples](https://docs.aws.amazon.com/en_us/code-library/latest/ug/ssm_code_examples.html),
  [scenario](https://docs.aws.amazon.com/code-library/latest/ug/ssm_example_ssm_Scenario_section.html),
  [GetParameters](https://docs.aws.amazon.com/code-library/latest/ug/ssm_example_ssm_GetParameters_section.html)
- **The CDK:** `StringParameter` and `StringListParameter` create `AWS::SSM::Parameter` (with
  description, allowed pattern, tier, data type); a CDK app can't create a SecureString.
  Reading: `valueForStringParameter` and `valueForTypedStringParameterV2` resolve at deploy
  time (a CloudFormation parameter of an `AWS::SSM::Parameter::Value` type, from general
  knowledge), `fromSecureStringParameterAttributes` needs a version, and `valueFromLookup`
  calls `GetParameter` at synthesis, caching in `cdk.context.json`.
  [aws_ssm](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ssm-readme.html)
- **Every deployment:** the bootstrap stack writes `/cdk-bootstrap/<qualifier>/version`
  (`hnb659fds` by default), and a deployment fails with "SSM parameter
  /cdk-bootstrap/hnb659fds/version not found" when it's missing. So every instance AWS Emulator UI
  deployed onto holds at least that parameter.
  [bootstrapping-env](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping-env.html)

Tiers:

- **Core:** GetParameter (with decryption), PutParameter (create and overwrite),
  DescribeParameters (the list), GetParametersByPath (how apps load configuration),
  DeleteParameter. The top of every count, and what the CDK and the code library use.
- **Common:** GetParameters, DeleteParameters (bulk reset), GetParameterHistory (the code
  library; low counts, but it's how a person sees what changed), tags (Add, List, Remove),
  labels (`LabelParameterVersion`, `UnlabelParameterVersion`, and reading by `name:label`):
  low counts, cheap to show.
- **Rare or production-only:** tiers and parameter policies (expiration and notifications
  cost money and need EventBridge on AWS), resource policies and shared parameters
  (cross-account), public parameters (`/aws/service/…`, published by AWS, likely absent from an
  emulator), the Secrets Manager reference path (read-only, belongs with Secrets Manager).

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack or their code wrote: browse to a path (`/myapp/dev/`), see values without
   opening each, a JSON value formatted, the type, version, and when it changed.
2. Seed configuration before running code: create several parameters under a path, often
   from a JSON object or `.env` lines they already have, with SecureStrings for secrets.
3. Change a value to steer the code (an endpoint pointing at the instance, a feature flag),
   then watch the code pick it up; check the history and go back to an earlier version.
4. Reset state: delete one parameter, a chosen set, or everything under a path.
5. See exactly what the code gets: the parameters under a path, recursive and decrypted, as
   `GetParametersByPath` returns them (and as a JSON object or `.env` lines to copy).
6. Hand a parameter to other code: copy its name, ARN, value, a `{{resolve:ssm:name:3}}`
   reference or an `aws ssm get-parameter` command.
7. Check a SecureString: reveal it, see which KMS key encrypts it, create one with a key from
   the KMS console.
8. Pin versions with labels (`stable`, `prod`) and read by label, when the code does.
9. Check the CDK's bootstrap version parameter when a deployment complains about it.

### How AWS presents it

Researched 2026-12-18 from the Systems Manager user guide; items marked (unverified) come from
general knowledge of the console, not from a page read.

- **Navigation:** Parameter Store is one entry in Systems Manager's navigation pane; its page
  has tabs My parameters, Shared with me (unverified) and Public parameters, where a "Select a
  service" dropdown lists AWS's own parameters under `/aws/service/`.
  [public parameters](https://docs.aws.amazon.com/systems-manager/latest/userguide/parameter-store-finding-public-parameters.html)
- **The list:** a search box takes a key (`Name`, `Type`, and more) and a value; `Name`
  offers `contains` (the console's default), `equals` and `begins-with`. Results page with an
  arrow at the top. The page reads no columns; the CLI's fields are name, type, last modified,
  user, version, tier and policies (columns unverified). No browsing by path is described.
  [parameter-search](https://docs.aws.amazon.com/systems-manager/latest/userguide/parameter-search.html)
- **Create parameter:** name (a hierarchy like `/Test/helloWorld`), description, tier
  (Standard or Advanced; Advanced can't go back), type, data type (`text`, `aws:ec2:image`, …),
  KMS key for a SecureString (blank for `alias/aws/ssm`, or an ID, ARN or alias), value, tags.
  The type can't be changed in the console, only through the CLI with `--overwrite`.
  [parameter-create-console](https://docs.aws.amazon.com/systems-manager/latest/userguide/parameter-create-console.html)
- **A parameter's page:** an Overview tab (a SecureString shows `******` until Show) and a
  History tab with every version; a Tags tab (unverified) and an Edit button (unverified).
  Up to 100 versions are kept; the oldest goes when a new one is written, unless it has a
  label, and then the write fails.
  [versions](https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-paramstore-versions.html)
- **Labels:** on the History tab, select a version, then Manage labels: add (which moves a
  label from another version) or remove (typing `Confirm`). At most 10 labels a version, one
  version a label; labels can't begin with a number, `aws` or `ssm`; the Labels column shows
  each version's.
  [labels](https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-paramstore-labels.html)
- **Delete:** tick the parameters on My parameters, Delete, then "Delete parameters" in a
  dialog; every version goes, and nothing can be restored.
  [deleting-parameters](https://docs.aws.amazon.com/systems-manager/latest/userguide/deleting-parameters.html)
- **Hierarchies:** at most 15 levels; `/name` and `name` are both root parameters. The
  console page describes no browsing by path; `GetParametersByPath` is the CLI's and code's.
  [hierarchies](https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-paramstore-hierarchies.html)
- **Secrets Manager references:** `GetParameter` and `GetParameters` read a secret as
  `/aws/reference/secretsmanager/<name>`, returning its value and a `SourceResult`; no other
  operation works on them, and they have no history.
  [integration-ps-secretsmanager](https://docs.aws.amazon.com/systems-manager/latest/userguide/integration-ps-secretsmanager.html)

### How others present it

- **Google Cloud Parameter Manager:** a parameter has a format (Unformatted, YAML or JSON)
  chosen at creation, a location, and labels; versions are added separately. Worth taking: a
  value's format known up front, so JSON is shown formatted and checked.
  [create-parameter](https://docs.cloud.google.com/secret-manager/parameter-manager/docs/create-parameter)
  Its versions can reference Secret Manager secrets and be rendered with them resolved
  (from the page's title and links; not read in detail).
- **Azure App Configuration:** Configuration explorer creates a key-value with key, value,
  label and content type; keys use `:` as a hierarchy. Import and export take a JSON, YAML or
  Properties file, flattening nested JSON into keys with a chosen separator and prefix, and
  export rebuilds the nesting. Worth taking: import a JSON file or object under a prefix, and
  export a path as nested JSON.
  [quickstart](https://learn.microsoft.com/azure/azure-app-configuration/quickstart-azure-app-configuration-create),
  [import-export](https://learn.microsoft.com/azure/azure-app-configuration/howto-import-export-data)
- **Parameter Store Manager (desktop, open source):** a tree of paths beside a flat list, keyword
  filtering with highlighting, path search with globs (`/path/**/*Url`), duplicating a
  parameter into the create form, converting between String and SecureString, one-click copy
  of a value. Version history is still on its to-do list. Worth taking: the tree, duplicate,
  copy value.
  [parameter-store-manager](https://github.com/smblee/parameter-store-manager)
- **LocalStack's resource browser:** create, open a parameter by its name to read its value,
  and delete selected parameters from an Actions menu; no editing described.
  [ssm](https://docs.localstack.cloud/aws/services/ssm)

Not confirmed from docs: AWS's Shared with me tab, list columns, Tags tab and Edit button;
Azure's explorer list, history and compare.

Ideas ranked for a person running the emulator locally:

1. Browse by path: a tree or breadcrumbs of path segments beside the list, with a count per
   folder, and a search that matches anywhere in the name (AWS's `contains`, Parameter Store
   Manager's tree and globs).
2. Values in the list (a SecureString masked), JSON formatted in the panel, and copy buttons
   for name, ARN, value, a `{{resolve:ssm:…}}` reference and a CLI command (new, Parameter
   Store Manager's copy).
3. Select several, or everything under a path, and delete them with one confirmation
   (`DeleteParameters` in tens) (AWS).
4. Edit in place: the current value prefilled (a SecureString's after Reveal), description
   and type changeable; restore an older version from the history in one action (better than
   AWS, which has no restore).
5. Seed from what they have: paste a JSON object or `.env` lines under a prefix, one
   parameter per key (Azure's import); duplicate a parameter into the create form (Parameter
   Store Manager).
6. "What the code gets": a path's parameters as `GetParametersByPath` returns them, recursive
   and decrypted, copyable as JSON or `.env` lines (Azure's export, new).
7. The history with labels, descriptions and who changed it; add, move and remove labels
   there (AWS's History tab).
8. The full create form: tier, data type, KMS key (from the instance's keys), allowed
   pattern, tags (AWS).

### Probe

**Run 2026-12-19 on 1.0.1296** (the script below, and a short check of `/` paths):

- An overwrite without `Description` keeps it; an overwrite may change the type (String to
  SecureString); `Tags` with `Overwrite` is refused (`ValidationException`), as AWS.
- `GetParametersByPath` on `/` lists the names without a leading slash at one level, and every
  name recursively; `/app/` reads as `/app`. `MaxResults` 11 is refused.
- `name:version` and `name:label` both read; labels move between versions (moving `stable` to
  version 2 removes it from version 1); invalid labels come back in `InvalidLabels`.
- `KeyId` is reported as given (`alias/probe`), and decryption works with that key.
- Tags round-trip through `AddTagsToResource`, `ListTagsForResource`,
  `RemoveTagsFromResource`. `/aws/reference/secretsmanager/<name>` answers the secret's value as
  a SecureString with a `SourceResult`. Public parameters under `/aws/service` aren't there.
- The 100-version limit, `AllowedPattern`, reserved prefixes and `ParameterVersionNotFound`
  behave as AWS. A deleted name can be created again at once, its history starting at 1.

Nothing in the console depended on a different answer, so it stays as built.

What the probe was written to look for, from the model and AWS's docs:

- `PutParameter`: version 1 and tier Standard on create; `ParameterAlreadyExists` without
  `Overwrite`; reserved prefixes (`aws`, `ssm`) refused; `Tags` with `Overwrite` refused;
  whether an overwrite without `Description` keeps the description; a type change with
  `Overwrite`; `AllowedPattern` enforced on overwrite; `aws:ec2:image` validated; 16 levels
  refused.
- SecureString: ciphertext without decryption, the plain value with it, a customer managed
  key by alias, and the `KeyId` that `DescribeParameters` reports.
- `DescribeParameters`: every field (description, tier, data type, user, policies), each
  filter (`BeginsWith`, `Contains`, `Path` with `OneLevel` and `Recursive`, `Type`, `Tier`,
  `tag:`), and `NextToken` paging.
- `GetParametersByPath`: one level against recursive, decryption, the `Label` filter, and
  `MaxResults` over 10 refused.
- History and labels: values per version (and decrypted), labels moving between versions,
  `InvalidLabels`, `name:label` and `name:version` with `Selector`, a missing version failing,
  the 100-version limit and the labelled oldest version blocking a write.
- Tags through `AddTagsToResource`, `ListTagsForResource`, `RemoveTagsFromResource`.
- `GetParameters` and `DeleteParameters` reporting missing names; `DeleteParameters` refusing
  more than 10; `ParameterNotFound` on a second delete; a re-created name starting again at
  version 1.
- What AWS provides that an emulator may not: `/aws/reference/secretsmanager/…`, public
  parameters under `/aws/service/`, expiration policies (Advanced tier).

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes SSM Parameter Store on a throwaway emulator: the core and common
# operations in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-ssm.sh
set -uo pipefail

ssm() { aws ssm "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }

step "PutParameter: String with a description and tags; Version 1, Tier Standard"
ssm put-parameter --name /app/dev/db/host --type String --value db.local \
  --description "Database host" --tags Key=team,Value=x
check "output has Version 1 and Tier Standard"

step "PutParameter: StringList, SecureString (default key), a root name with no /"
ssm put-parameter --name /app/dev/db/replicas --type StringList --value a,b,c
ssm put-parameter --name /app/dev/db/password --type SecureString --value s3cret
ssm put-parameter --name plain-root --type String --value root-value
ssm put-parameter --name /app/prod/db/host --type String --value db.prod
ssm put-parameter --name /app/dev/config --type String \
  --value '{"debug": true, "endpoint": "http://localhost:4566"}'

step "PutParameter on an existing name without Overwrite (AWS: ParameterAlreadyExists)"
ssm put-parameter --name /app/dev/db/host --type String --value other

step "PutParameter with a reserved prefix (AWS: names can't begin with aws or ssm)"
ssm put-parameter --name /aws/mine --type String --value x
ssm put-parameter --name ssm-mine --type String --value x

step "GetParameter: String, StringList; SecureString without and with decryption"
ssm get-parameter --name /app/dev/db/host
ssm get-parameter --name /app/dev/db/replicas --query Parameter.Value
ssm get-parameter --name /app/dev/db/password --query Parameter.Value
check "without decryption the SecureString value is ciphertext, not s3cret"
ssm get-parameter --name /app/dev/db/password --with-decryption --query Parameter.Value
ssm get-parameter --name /app/dev/nope
check "a missing name answers ParameterNotFound"

step "SecureString with a customer managed KMS key, by alias"
key="$(aws kms create-key --query KeyMetadata.KeyId --output text 2>&1)"
aws kms create-alias --alias-name alias/probe --target-key-id "$key" 2>&1
ssm put-parameter --name /app/dev/api/token --type SecureString --value tok --key-id alias/probe
ssm describe-parameters --parameter-filters Key=Name,Values=/app/dev/api/token \
  --query 'Parameters[].[Name,KeyId]'
ssm get-parameter --name /app/dev/api/token --with-decryption --query Parameter.Value
check "KeyId reads alias/probe (or the key's ID) and decryption returns tok"

step "GetParameters: several names, one missing"
ssm get-parameters --names /app/dev/db/host /app/dev/db/replicas /app/dev/missing \
  --query '{Names:Parameters[].Name,Invalid:InvalidParameters}'

step "DescribeParameters: every field, then each filter"
ssm describe-parameters --parameter-filters Key=Name,Values=/app/dev/db/host
check "Description, Tier, DataType text, LastModifiedUser, ARN, Version are all present"
ssm describe-parameters --parameter-filters Key=Name,Option=BeginsWith,Values=/app/dev \
  --query 'Parameters[].Name'
ssm describe-parameters --parameter-filters Key=Name,Option=Contains,Values=db \
  --query 'Parameters[].Name'
ssm describe-parameters --parameter-filters Key=Path,Option=OneLevel,Values=/app/dev \
  --query 'Parameters[].Name'
ssm describe-parameters --parameter-filters Key=Path,Option=Recursive,Values=/app \
  --query 'Parameters[].Name'
ssm describe-parameters --parameter-filters Key=Type,Values=SecureString \
  --query 'Parameters[].Name'
ssm describe-parameters --parameter-filters Key=tag:team,Values=x --query 'Parameters[].Name'
ssm describe-parameters --parameter-filters Key=Tier,Values=Standard --query 'length(Parameters)'
check "each filter narrows as AWS documents (OneLevel: only /app/dev/config)"

step "DescribeParameters pages with MaxResults and NextToken"
page="$(aws ssm describe-parameters --max-results 2 --no-paginate --output json)"
echo "$page" | jq '{names:[.Parameters[].Name],NextToken}'
token="$(echo "$page" | jq -r '.NextToken // "null"')"
if [ "$token" != null ]; then
  aws ssm describe-parameters --max-results 2 --next-token "$token" --no-paginate --output json |
    jq '[.Parameters[].Name]'
else
  check "no NextToken at MaxResults 2"
fi

step "GetParametersByPath: one level, recursive, with decryption, MaxResults over 10"
ssm get-parameters-by-path --path /app/dev --query 'Parameters[].Name'
ssm get-parameters-by-path --path /app --recursive --with-decryption \
  --query 'Parameters[].[Name,Value]'
ssm get-parameters-by-path --path /app --recursive --max-results 11 --no-paginate
check "MaxResults 11 is refused (AWS: 1 to 10)"

step "Overwrite: a new version; does the description stay when not given again?"
ssm put-parameter --name /app/dev/db/host --type String --value db2.local --overwrite
ssm describe-parameters --parameter-filters Key=Name,Values=/app/dev/db/host \
  --query 'Parameters[].[Version,Description]'
check "AWS keeps the description when an overwrite omits it (look it up; note either way)"
ssm put-parameter --name /app/dev/db/host --type String --value db3.local --overwrite \
  --tags Key=a,Value=b
check "AWS refuses Tags with Overwrite (ValidationException)"

step "Overwrite changing the type (String to SecureString), as the CLI allows"
ssm put-parameter --name /app/dev/db/host --type SecureString --value db4.local --overwrite
ssm get-parameter --name /app/dev/db/host --query 'Parameter.[Type,Version]'

step "GetParameterHistory, without and with decryption"
ssm get-parameter-history --name /app/dev/db/host \
  --query 'Parameters[].[Version,Type,Value,Description,LastModifiedUser,Labels]'
ssm get-parameter-history --name /app/dev/db/host --with-decryption \
  --query 'Parameters[].[Version,Value]'

step "LabelParameterVersion, GetParameter by label and by version, UnlabelParameterVersion"
ssm label-parameter-version --name /app/dev/db/host --parameter-version 1 --labels stable
ssm label-parameter-version --name /app/dev/db/host --labels latest
ssm label-parameter-version --name /app/dev/db/host --parameter-version 2 \
  --labels aws-bad 1bad ok-label
check "aws-bad and 1bad come back in InvalidLabels"
ssm get-parameter --name /app/dev/db/host:stable --query 'Parameter.[Value,Version,Selector]'
ssm get-parameter --name /app/dev/db/host:2 --query 'Parameter.[Value,Version,Selector]'
ssm get-parameter --name /app/dev/db/host:99
check "a version that doesn't exist fails (ParameterVersionNotFound), no fallback"
ssm label-parameter-version --name /app/dev/db/host --parameter-version 2 --labels stable
ssm get-parameter-history --name /app/dev/db/host --query 'Parameters[].[Version,Labels]'
check "moving stable to version 2 removes it from version 1"
ssm get-parameters-by-path --path /app/dev/db --parameter-filters Key=Label,Values=stable \
  --query 'Parameters[].Name'
ssm unlabel-parameter-version --name /app/dev/db/host --parameter-version 2 --labels stable
ssm get-parameter-history --name /app/dev/db/host --query 'Parameters[].[Version,Labels]'

step "Data types: aws:ec2:image (validated) and text"
ssm put-parameter --name /app/dev/ami --type String --data-type aws:ec2:image \
  --value ami-0123456789abcdef0
ssm put-parameter --name /app/dev/ami-bad --type String --data-type aws:ec2:image --value nope
check "a value that isn't an AMI ID is refused; AWS validates asynchronously against EC2"

step "AllowedPattern: a value that doesn't match"
ssm put-parameter --name /app/dev/port --type String --value 8080 --allowed-pattern '^\d{1,4}$'
ssm put-parameter --name /app/dev/port --type String --value 80800 --overwrite
check "the overwrite fails with ParameterPatternMismatchException"

step "Advanced tier with an expiration policy"
policy='[{"Type":"Expiration","Version":"1.0",'
policy+='"Attributes":{"Timestamp":"2030-01-01T00:00:00.000Z"}}]'
ssm put-parameter --name /app/dev/temp --type String --value t --tier Advanced --policies "$policy"
ssm describe-parameters --parameter-filters Key=Name,Values=/app/dev/temp \
  --query 'Parameters[].[Tier,Policies]'

step "Tags: AddTagsToResource, ListTagsForResource, RemoveTagsFromResource"
ssm add-tags-to-resource --resource-type Parameter --resource-id /app/dev/db/replicas \
  --tags Key=env,Value=dev
ssm list-tags-for-resource --resource-type Parameter --resource-id /app/dev/db/replicas
ssm remove-tags-from-resource --resource-type Parameter --resource-id /app/dev/db/replicas \
  --tag-keys env
ssm list-tags-for-resource --resource-type Parameter --resource-id /app/dev/db/replicas

step "A Secrets Manager secret read through /aws/reference/secretsmanager"
aws secretsmanager create-secret --name probe-secret --secret-string hunter2 --output json 2>&1
ssm get-parameter --name /aws/reference/secretsmanager/probe-secret --with-decryption \
  --query 'Parameter.[Type,Value,SourceResult]'
check "AWS answers a SecureString with the secret's value and a SourceResult"

step "Public parameters under /aws/service"
ssm get-parameters-by-path --path /aws/service/list --query 'length(Parameters)'
check "AWS publishes these; an emulator may hold none"

step "100 versions: the oldest goes at the 101st, unless it has a label"
for i in $(seq 1 100); do
  aws ssm put-parameter --name /app/dev/many --type String --value "v$i" --overwrite >/dev/null 2>&1
done
ssm get-parameter-history --name /app/dev/many \
  --query '{count:length(Parameters),first:Parameters[0].Version}'
check "100 versions kept, the first being version 1"
aws ssm put-parameter --name /app/dev/many --type String --value v101 --overwrite >/dev/null 2>&1
ssm get-parameter-history --name /app/dev/many \
  --query '{count:length(Parameters),first:Parameters[0].Version}'
check "still 100, the first being version 2"
ssm label-parameter-version --name /app/dev/many --parameter-version 2 --labels pinned
ssm put-parameter --name /app/dev/many --type String --value v102 --overwrite
check "AWS refuses this put (ParameterMaxVersionLimitExceeded): the oldest has a label"

step "Hierarchy depth: 16 levels (AWS: at most 15)"
ssm put-parameter --name /a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p --type String --value deep

step "The CDK's bootstrap version parameter (after a deployment, not in a fresh instance)"
ssm get-parameter --name /cdk-bootstrap/hnb659fds/version

step "DeleteParameter, a missing one, then DeleteParameters with a missing name"
ssm delete-parameter --name plain-root
ssm delete-parameter --name plain-root
check "deleting it again answers ParameterNotFound"
ssm delete-parameters --names /app/dev/db/host /app/dev/db/replicas /app/dev/nope
check "DeletedParameters has two names, InvalidParameters has /app/dev/nope"
names="$(seq 1 11 | sed 's|^|/x/|' | tr '\n' ' ')"
# shellcheck disable=SC2086
ssm delete-parameters --names $names
check "11 names are refused (AWS: at most 10)"

step "Re-create a deleted name at once (AWS's console asks to wait 30 seconds)"
ssm put-parameter --name /app/dev/db/host --type String --value again
ssm get-parameter-history --name /app/dev/db/host --query 'Parameters[].Version'
check "the history starts again at version 1"

step "What's left"
ssm describe-parameters --query 'Parameters[].Name'
```

## Plan

The plan was written before the probe ran, so every step below that rests on how the emulator
behaves names the probe check it waited on. The probe has since run (2026-12-19, see Probe)
and answered each as the plan assumed. Nothing in the plan needed those answers to pick a
layout.

### Operations

Every operation goes through `sdkCall` (typed, from the renderer): SSM speaks JSON 1.1 and has
no streaming operations, so no engine method is needed. The console reads the instance's KMS
keys through the KMS console's own client (`src/api/kms/`), for the key picker.

**Core**

| Operation | Page | For |
| --- | --- | --- |
| DescribeParameters | Parameters | already there (the list, every page); also the panel's details, the paths and their counts, and the search (see below) |
| GetParameters | Parameters | values in the list, 10 names a call, never decrypted (a SecureString shows masked) |
| GetParameter | the parameter's panel | already there (the value, and Reveal with decryption); also an older version by `name:version`, to reveal it (waits on the probe's `Selector` check) |
| GetParametersByPath | Parameters (Read path) | what code gets: recursive, decryption off until the person turns it on, every page; copy as a JSON object or `.env` lines |
| PutParameter | Parameters, the parameter's panel | already there (create, new version); the full create form, Edit, Duplicate, Restore, Paste parameters (see below) |
| DeleteParameter | the parameter's panel | already there |

What the Core rows add:

- DescribeParameters already returns each parameter's description, tier, data type, KMS key,
  allowed pattern and last user, so the panel shows them without another call (the probe's
  every-field check). Paths, their counts and a search anywhere in a name are worked out in the
  renderer from the names the list already reads, so they don't wait on the probe's filter
  checks.
- PutParameter: create gains description, KMS key, allowed pattern and tags. Edit starts from
  the current value and can change the description and type; both wait on the probe's checks
  (whether an overwrite without `Description` keeps it, and a type change with `Overwrite`).

**Common**

| Operation | Page | For |
| --- | --- | --- |
| DeleteParameters | Parameters | delete the chosen parameters, or everything under a path, 10 names a call, listing any it couldn't delete (`InvalidParameters`) |
| GetParameterHistory | the parameter's panel | already there; gains each version's labels, description and user, and Restore |
| LabelParameterVersion, UnlabelParameterVersion | the parameter's panel (History) | add a label to a version (which moves it from another), remove one; `InvalidLabels` shown |
| ListTagsForResource, AddTagsToResource, RemoveTagsFromResource | the parameter's panel (Tags) | tags, edited apart from the value, since AWS refuses `Tags` with `Overwrite` (waits on the probe's tags check) |
| ListKeys, ListAliases (KMS) | Create parameter | pick a SecureString's key from the instance's keys, or leave the default |

**Left out**, reachable from the generic console and the catalog (ontology rule 12):

- Choosing a tier and parameter policies (`Tier`, `Policies`): rare locally; on AWS they cost
  money and expiration needs EventBridge, and the probe hasn't shown whether the emulator
  honours either. The panel shows a parameter's tier and policies when a stack set them.
- Choosing a data type (`aws:ec2:image`): rare locally, and AWS validates it against EC2
  after the write; the probe's data-type check would show what the emulator does. The panel
  shows it.
- Sharing (`PutResourcePolicy`, `GetResourcePolicies`, `DeleteResourcePolicy`, the `Shared`
  filter): cross-account, and Advanced tier only.
- Public parameters (`/aws/service/…`): published by AWS; likely absent from an emulator (the
  probe's public-parameters check).
- Secrets Manager references (`/aws/reference/secretsmanager/…`): read-only and belong to the
  Secrets Manager console.
- Change Manager's three operations: not implemented, and not Parameter Store's.
- SSM's other nouns (documents, Automation, Run Command, associations, maintenance windows,
  OpsCenter, inventory, patching, sessions, managed nodes, …): out of scope for this console.
- Reading parameters from a file or writing a path to one: a file needs the main process
  (`mainOnly`) and a new protocol method; pasting text and copying cover both.

### Workflows

- See what a stack or code wrote: open a path (`/app/dev/`), see the paths under it with their
  counts and its parameters with their values, pick one: its value (JSON formatted), type,
  version, description, last change and who made it (DescribeParameters, GetParameters,
  GetParameter, GetParameterHistory), on Parameters.
- Seed configuration: Paste parameters under the current path, a JSON object (nested keys
  joined with `/`) or `.env` lines, with one type for all and a preview of every name, then
  one write each (PutParameter); an existing name fails unless the person ticks Overwrite,
  which writes a new version. Or Create one with the full form, or Duplicate one into it. On
  Parameters.
- Change a value: Edit, the current value filled in (a SecureString's after Reveal), with its
  description and type (PutParameter with `Overwrite`); then the history shows the new
  version, and Restore writes an older version's value as a new one (GetParameterHistory,
  PutParameter), on the parameter's panel. A write fails at 100 versions when the oldest has a
  label (the probe's 100-versions check); the panel shows the error as is.
- Reset: delete one parameter (DeleteParameter), tick several and delete them, or Delete
  everything under a path, typing the path (DeleteParameters in tens). **Destructive**: each
  confirms first; the bulk ones say how many they delete and list any they couldn't. On
  Parameters.
- See exactly what code gets: Read path, with Recursive and Decrypt switches (Decrypt off at
  first), every page (GetParametersByPath); copy the result as JSON or `.env` lines. On
  Parameters.
- Hand a parameter on: copy its name, ARN, value, a `{{resolve:ssm:name:3}}` reference
  (`ssm-secure` for a SecureString) or an `aws ssm get-parameter` command with the instance's
  endpoint, on the parameter's panel.
- Check a SecureString: Reveal (GetParameter with decryption), its KMS key in the details
  (DescribeParameters); create one with a key picked from the instance's keys (KMS ListKeys,
  ListAliases; PutParameter with `KeyId`), on Parameters and the panel. Decrypted values are
  never cached, as today.
- Pin versions with labels: in the history, add a label to a version or remove one
  (LabelParameterVersion, UnlabelParameterVersion; removing is **destructive**, since code
  reading by that label then fails, and confirms first); copy a reference by label. On the
  parameter's panel. Labels moving between versions waits on the probe's labels check.
- Check the CDK's bootstrap version: open `/cdk-bootstrap/`, like any other path. Nothing new.

No state is asynchronous: nothing polls.

### Layouts

Every layout keeps the left panel's entry for SSM and the route `/ssm`. Whether its label and
heading should read "Parameter Store" is an open question under Decision.

**A. Today's page, extended.** One page, Parameters (`/ssm`, `?name=` for the panel, as
today); the left panel lists "Parameters". The list gains a search that matches anywhere in a
name, a Type filter, a Value column (SecureStrings masked), checkboxes and a toolbar: Create,
Paste parameters, Read path (a dialog), Delete N. The panel gains copy buttons, Edit with the
value filled in, Duplicate, a history with labels and Restore, and Tags. Serves handing a
parameter on, changing a value and labels well; a path is only something typed into the
search, so seeding and resetting a path, and seeing what's under it, mean typing it first.
Resembles today's console plus S3's object panel. About 6 new files (paste, read path, delete
several, tags, history, copy actions), 6 changed. Needs nothing new.

```
SSM parameters                    [Create parameter] [Paste parameters] [Read path]
[Search names: db              ] [Type: All v]                  [Delete 2 parameters]
+---------------------------------------------------+ +-------------------------------+
| [ ] Name                Type      Value      Ver   | | /app/dev/db/host          [x] |
| [x] /app/dev/db/host    String    db.local   3     | | db.local     [Edit] [Copy v]  |
| [x] /app/dev/db/password Secure   ******     1     | | Type String · Version 3       |
| [ ] /app/prod/db/host   String    db.prod    1     | | Description Database host     |
|                                                   | | History  Tags                 |
|                                                   | | 3  db.local   latest  [Restore]|
|                                                   | | 2  db2.local  stable  [Restore]|
+---------------------------------------------------+ +-------------------------------+
```

**B. Browse by path (recommended).** One page, Parameters (`/ssm`), with the open path in
`?path=` beside today's `?name=`; the left panel lists "Parameters". Breadcrumbs of the path's
segments head the list, then the paths under it (each with how many parameters it holds) and
the parameters at that level with their values; choosing a path opens it, choosing a
parameter opens A's panel beside the list. A search over every name, anywhere in it, swaps the
list for flat matches. The path's toolbar acts on it: Create (the name starts with the path),
Paste parameters under it, Read path (what code gets, recursive), Delete everything under it,
and Delete N for ticked rows. Serves seeing what a stack wrote, seeding, resetting and reading
a path well, since each starts from the path; seeing everything at once means the search or
Read path, and a long history is squeezed in the panel. Resembles S3's Objects page (prefixes,
checkboxes, a panel at the side). About 8 new files (A's, plus the path's rows and its
breadcrumbs, and the path logic as plain functions in `paths.ts` with unit tests), 6 changed.
Needs nothing new.

```
SSM > / > app > dev                [Create parameter] [Paste parameters] [Read path]
[Search all names               ]          [Delete everything under /app/dev/] [Delete 1]
+---------------------------------------------------+ +-------------------------------+
| [ ] Name             Type      Value         Ver   | | /app/dev/config           [x] |
| [ ] db/              4 parameters                  | | {                             |
| [ ] api/             1 parameter                   | |   "debug": true,              |
| [x] config           String    {"debug":…    1     | |   "endpoint": "http://…"      |
| [ ] port             String    8080          2     | | }        [Edit] [Duplicate]   |
|                                                   | | [Copy name] [Copy resolve v]  |
|                                                   | | Details  History  Tags        |
+---------------------------------------------------+ +-------------------------------+
```

**C. A parameter's own page, and a page to read a path.** Three pages: Parameters (`/ssm`,
A's list without the panel), a parameter (`/ssm/parameter?name=…`) with tabs Overview (value,
details, copy buttons, Edit, Duplicate, Delete), History (labels, Restore, Reveal per version)
and Tags, and Read path (`/ssm/read?path=…`): a path, Recursive and Decrypt, the result as a
table and as JSON or `.env` lines to copy. The left panel lists "Parameters" and "Read path".
Today's `?name=` links move to the parameter's page, and the smoke test's step then waits on
that page. Serves history, labels and reading a path well, with room for each; browsing values
means going back and forth between the list and a page. Resembles ACM's certificate page and
RDS's database page, with IAM's several top-level pages. About 9 new files, 6 changed. Uses
tabs, which exist.

```
SSM > Parameters > /app/dev/db/host
/app/dev/db/host                    [Edit] [Duplicate] [Copy v] [Delete]
Overview | History | Tags
+--------------------------------------------------------------------------------------+
| Version  Value       Labels           Description     Modified by       [Reveal]     |
| 3        db.local    latest           Database host   12-18 10:02 probe  [Restore]   |
| 2        db2.local   stable [+label]  Database host   12-18 09:40 probe  [Restore]   |
| 1        db.local                     Database host   12-18 09:30 probe  [Restore]   |
+--------------------------------------------------------------------------------------+
```

Recommended: **B**. Paths are how almost everyone names parameters, and the four most
frequent use cases (see what was written, seed, reset, read what code gets) each start from a
path, which B keeps on screen while A makes the person type it; B keeps the route, the panel
and the smoke test's steps, and C's parameter page can be added later if the panel proves too
small for the history.

### Needs permission

- No new `@aws-sdk/client-*` package: `@aws-sdk/client-ssm` (3.1184.0) is already an engine
  dev dependency, and the `SSM` namespace is in `src/engine/src/sdk.ts`.
- No new dependency, no shadcn component (each layout uses table, checkbox, select, dialog,
  alert dialog, textarea and tabs, which exist), and no new protocol method.
- No new ontology term or rule: parameter, path, version, label, tier and SecureString are
  AWS's own words. The console says "path", not "folder", for a level of the hierarchy.

### Decision

2026-12-18: Andrew approved the research. Layout: **B, browse by path**, the recommended one;
Andrew chose it ("Build with those", 2026-12-18 18:23 UTC). The smaller open questions were
settled with the safer choice, as the session told him before he said to build:

- The left panel keeps the service label "SSM" and its page "Parameters", so the smoke test's
  service list stays as it is; the page's heading says Parameter Store.
- Paste parameters fails on a name that exists unless Overwrite is ticked (as Create does),
  and goes on to the next name, listing each failure.
- Read path starts with Decrypt off; Recursive starts on.
- The build doesn't wait for the probe: what rests on the emulator's behaviour is listed under
  Build, to check when the probe runs.

No new package, component, protocol method or term.

## Build

Built 2026-12-18 (layout B).

Files added, all in this console's folders:

- `src/frontend/src/features/ssm/paths.ts`: the hierarchy as plain functions (a typed path
  normalized, a level's paths with their counts and its parameters, everything under a path,
  breadcrumb steps, the search anywhere in a name), tested in `test/ssm-paths.test.ts`
- `src/frontend/src/features/ssm/values.ts`: a value formatted when JSON, the
  `{{resolve:ssm:…}}` reference and the CLI command, pasted JSON and `.env` lines into
  parameters, a path's parameters copied as JSON or `.env` lines (which paste reads back), the
  batches of 10, saving tags as removals and additions, the KMS key picker's choices; tested in
  `test/ssm-values.test.ts`
- `parameter-list.tsx` (a level's paths and parameters, or a search's matches, with values,
  ticks and Delete N), `parameter-history.tsx` (versions with labels, description and user;
  Reveal per SecureString version, Restore, add and remove labels), `parameter-tags.tsx`,
  `parameter-references.tsx` (copy name, ARN, value once shown, reference, CLI command),
  `edit-parameter-dialog.tsx` (value prefilled, a SecureString's decrypted while open; type,
  key and description), `paste-parameters-dialog.tsx`, `read-path-dialog.tsx`,
  `delete-path-dialog.tsx` (typing the path), `kms-key-select.tsx` (the instance's enabled
  symmetric keys, through the KMS console's client)

Files changed:

- `parameters-page.tsx`: breadcrumbs of the path, the toolbar (Read path, Paste parameters,
  Create parameter, Delete everything under the path), the search, the list and the panel
- `parameter-panel.tsx`: Edit, Duplicate, Delete; the value formatted; Copy; tabs Details
  (everything DescribeParameters says), History, Tags
- `create-parameter-dialog.tsx`: the name starts with the open path; KMS key, allowed pattern
  and tags; Duplicate opens it as a copy of a parameter
- `src/frontend/src/api/ssm/client.ts`, `map.ts`, `queries.ts`: GetParameters (values, never
  decrypted; SecureStrings left out), GetParametersByPath (every page, through a mutation so
  decrypted values are never cached), PutParameter with Overwrite (type, description, key),
  restore, DeleteParameters in tens, LabelParameterVersion, UnlabelParameterVersion, tags; the
  summary now holds everything DescribeParameters returns, and a version its labels and key
- `test/ssm-map.test.ts`: the summary's and version's new members, values, read and tags
- Removed `edit-value-dialog.tsx` (replaced by `edit-parameter-dialog.tsx`)

Shared files, applied by the session that committed: the route's `?path=` (`router.tsx`), and
the smoke step (`src/desktop/test/smoke.mjs`); `service-views.ts` needed no change. The smoke step pastes `/smoke/greeting` and a JSON `/smoke/config` at the root,
opens `smoke/`, sees the JSON formatted, edits the greeting, restores version 1 as version 3,
labels it `stable` (`12-ssm`), reads the path (`12-ssm-read-path`), then deletes everything
under `/smoke/` by typing it (`12-ssm-reset`).

Checks: none ran in this session (no node_modules, and the Nix dev shell can't download the
emulator), except the three SSM unit test files under plain `node --test`, which pass. To run
on Andrew's machine: just verify, just smoke-desktop 9483 and its screenshots, just check, and
the probe in the Research section. Formatting wasn't run either: `just fmt` may rewrap a few
lines.

Waiting on the probe (each shows its error as SSM returns it, so nothing breaks silently);
the probe has since answered every one as assumed (see Iterations):

- whether an overwrite without `Description` keeps it (Edit sends the description it shows,
  so only clearing it depends on this), and a type change with `Overwrite`
- `GetParametersByPath` on `/` and on a path ending in `/`, and `MaxResults` 10
- `name:version` for Reveal and Restore of older versions, and labels moving between versions
- `KeyId` as DescribeParameters reports it (the details and the key picker show it as is)
- tags through `AddTagsToResource`, `ListTagsForResource`, `RemoveTagsFromResource`

Left for the next iteration:

- ~~Share S3's `PairsEditor` and `pairsProblem` from `components/`~~ (done: both now live
  in `components/pairs-editor.tsx` and `components/pairs.ts`)
- Tier, policies and data type in the create form (shown in the details only)
- C's parameter page, if the panel proves too small for a long history

## Iterations

- 2026-12-19: ran the probe; every open question came back as the console assumed, so no change. Claude's call (review delegated).
