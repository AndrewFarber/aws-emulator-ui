# Secrets Manager console (`secretsmanager`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Security, Identity, & Compliance · Custom console: Secrets
(`/secretsmanager`, `?q=` and `?scheduled=hide`): every secret, those scheduled for deletion
included unless hidden, searched by name, description and tags, several deleted at once; one
secret on its own page (`/secretsmanager/$secret`): its value on Reveal, references to copy,
details and tags (editable), versions and their labels, rotation and resource policy; create,
edit value, delete (scheduled or now) and restore

## Research

### Model

26 operations, all 26 implemented; the model binds no model resources. So no page depends on a
not-implemented operation, and the probe decides what's usable.

The nouns that matter for a console:

- Secret: `CreateSecret` (name, description, KMS key, `SecretString` or `SecretBinary`, tags,
  replica Regions, a `ClientRequestToken` that makes the first version's ID), `DescribeSecret`
  (never the value), `ListSecrets` (filters `name`, `description`, `tag-key`, `tag-value`,
  `primary-region`, `owning-service` and `all`; `SortBy` `name`, `created_date`,
  `last_changed_date` or `last_accessed_date`; `SortOrder`; `IncludePlannedDeletion`, off by
  default), `UpdateSecret` (description, KMS key, and a value, which makes a new version),
  `DeleteSecret` (`RecoveryWindowInDays` 7 to 30, or `ForceDeleteWithoutRecovery`),
  `RestoreSecret`
- SecretValue: `GetSecretValue` (by `VersionId` or `VersionStage`, `AWSCURRENT` by default),
  `PutSecretValue` (a new version, with optional `VersionStages`), `BatchGetSecretValue` (up to
  20 secrets by ID or by the same filters as `ListSecrets`, with per-secret `Errors`)
- Versions and staging labels: `ListSecretVersionIds` (`IncludeDeprecated` for versions with no
  label; each entry has `LastAccessedDate` and `KmsKeyIds`), `UpdateSecretVersionStage` (move a
  label with `MoveToVersionId` and `RemoveFromVersionId`); `DescribeSecret` returns
  `VersionIdsToStages`
- Rotation: `RotateSecret` (a Lambda ARN, `RotationRules` with `AutomaticallyAfterDays` or a
  `ScheduleExpression` and a `Duration`, `RotateImmediately`), `CancelRotateSecret`;
  `DescribeSecret` returns `RotationEnabled`, `RotationLambdaARN`, `RotationRules`,
  `LastRotatedDate` and `NextRotationDate`
- Tags: `TagResource`, `UntagResource`
- Resource policy: `GetResourcePolicy`, `PutResourcePolicy` (with `BlockPublicPolicy`),
  `DeleteResourcePolicy`, `ValidateResourcePolicy`, and the newer `ListResourcePolicies`
- `GetRandomPassword`: length 1 to 4096 (32 by default), excluded characters, numbers,
  punctuation, upper or lower case, spaces, and `RequireEachIncludedType`
- Replication, production-only: `ReplicateSecretToRegions`, `RemoveRegionsFromReplication`,
  `StopReplicationToReplica`, and the cross-account pair `AssociateCrossAccountReplica` and
  `DisassociateCrossAccountReplica`

`OwningService` is the service that created and manages the secret, such as RDS for a
database's master password; the console shows it as "Managed by" (since iteration 1). One member
the console doesn't read: `Type` with `ExternalSecretRotationMetadata` (managed external
secrets held by a partner such as 1Password; meaningless on a local instance).

Values are limited to 65,536 bytes; `SecretString` and `SecretBinary` are marked sensitive in the
model, and AWS recommends a JSON object of key/value pairs for a string value.

Resource types: `AWS::SecretsManager::Secret`, `AWS::SecretsManager::ResourcePolicy` and
`AWS::SecretsManager::RotationSchedule` are created; `AWS::SecretsManager::SecretTargetAttachment`
is not created. The CDK makes a target attachment when a secret is attached to a database (from
general knowledge: `secret.attach(db)`, and RDS's generated credentials), so on this release
such a secret lacks the host, port and engine fields the attachment would add, and a deployment's
result lists the type (ontology rule 9).

### Console before iteration 1

One page in the left panel, Secrets (`/secretsmanager`), labelled "Secrets Manager", and a page
per secret (`/secretsmanager/$secret`), reached from the list or from the RDS console's connect
card, which opens a database's master password secret by its ARN.

- **The list:** every secret, all pages read before showing (`ListSecrets` with
  `IncludePlannedDeletion`), sorted by name: name (a "Scheduled for deletion" badge when it is),
  description, last changed, and a delete button per row. Choosing a name opens its page.
- **Create secret:** a dialog with name, description, a value typed as plain text or as
  key/value pairs (stored as one JSON object of strings), and a KMS key ID typed by hand.
- **A secret's page:** its name and ARN; details (description, created, last changed, last
  accessed, KMS key, deletion requested) and tags; the value, hidden until Reveal value
  (`GetSecretValue`, kept only while the page is open), shown as a key/value table when it's a
  flat JSON object, as text otherwise, and as a size for a binary value; and the versions
  (`ListSecretVersionIds` with deprecated ones: ID, staging labels, created).
- **New value:** a dialog that starts empty and writes a new `AWSCURRENT` version
  (`PutSecretValue`).
- **Delete:** a confirmation with a recovery window (30 days by default, 7 to 30) or "Delete
  now, without recovery"; a secret already scheduled can only be deleted now. **Restore** on a
  scheduled secret's page.
- **Smoke test:** creates `smoke/secret`, checks the value isn't shown, reveals it (`11-secret`).
- **Tests:** `src/frontend/test/secretsmanager-map.test.ts` for the output mapping.

Missing or awkward, against the use cases below:

- No search or filter, though names are usually paths (`app/dev/db`) and AWS's filters
  (name prefix, description, tags) are one call away; no columns for tags, owning service or
  rotation, so a secret RDS manages looks like any other.
- The value can't be copied: no copy button for the whole value, one field, the name, the ARN, a
  `{{resolve:secretsmanager:…}}` reference or a CLI command. Nested JSON shows as unformatted
  text; a binary value shows only its size.
- New value starts empty, so changing one field of a JSON secret means retyping all of them; the
  description, the KMS key and the tags can't be changed after creation (`UpdateSecret`,
  `TagResource`, `UntagResource` aren't called).
- Create can't add tags, store a binary value or generate a password (`GetRandomPassword`), the
  CDK's most common way to fill a secret (`generateSecretString`); the KMS key is typed by hand
  rather than chosen from the instance's keys.
- Versions can't be opened: no way to read an older version's value, restore it (move
  `AWSCURRENT` with `UpdateSecretVersionStage`) or add a custom label. `AWSPENDING` isn't
  called out.
- Rotation isn't shown at all, though the CDK's `addRotationSchedule` makes a
  `RotationSchedule` the release creates: no status, Lambda, schedule, last or next rotation,
  and no "Rotate now".
- No resource policy, though `grantRead` across accounts and `ResourcePolicy` write one.
- Deleting defaults to a 30-day window. Locally people mostly want the name back at once (a
  scheduled secret's name can't be reused, so a re-deployed stack or re-run seed script fails).
  Delete is one secret at a time, and the list always shows scheduled secrets, with no toggle.
- Opened from RDS, the page's heading and breadcrumb show the ARN, not the name.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create. The
AWS SDK examples repository couldn't be read through the GitHub API from this session (access
refused), so its contents come from AWS's code library pages instead.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| GetSecretValue | 6,408 | 304,640 (22,912 as `get_secret_value(SecretId`) |
| CreateSecret | 1,058 | 16,704 |
| PutSecretValue | 886 | 3,168 |
| DeleteSecret | 583 | |
| ListSecrets | 508 | 10,896 |
| DescribeSecret | 495 | |
| UpdateSecret | 380 | |
| RotateSecret | 148 | |
| TagResource (with `client-secrets-manager`) | 127 | |
| RestoreSecret | 111 | |
| UpdateSecretVersionStage | 109 | |
| GetRandomPassword | 104 | |
| ListSecretVersionIds | 81 | |
| BatchGetSecretValue | 80 | |
| PutResourcePolicy (with `client-secrets-manager`) | 51 | |
| ValidateResourcePolicy | 40 | |

The plain Python `get_secret_value(` is inflated by other libraries (pydantic's `SecretStr`
has a method of that name, from general knowledge), so the narrower query in brackets is the
better signal. CDK usage in TypeScript: `generateSecretString` 4,108, `new
secretsmanager.Secret(` 3,628, `Secret.fromSecretNameV2` 1,544, `secretValueFromJson` 1,074,
`addRotationSchedule` 212. Counts are GitHub's estimates, with forks, vendored code and tests.

- **AWS's code library:** its action examples are only `GetSecretValue` and
  `BatchGetSecretValue`. Its getting-started scenario, "Moving hardcoded secrets to secure secret
  storage", runs `CreateSecret` (a JSON object, tags), `DescribeSecret` (for the ARN),
  `PutResourcePolicy`, `TagResource`, `GetSecretValue`, `UpdateSecret` with a new value,
  `GetSecretValue` again, `DescribeSecret` for rotation, and `DeleteSecret` with
  `ForceDeleteWithoutRecovery` to clean up.
  [basics](https://docs.aws.amazon.com/code-library/latest/ug/secrets-manager_code_examples_basics.md),
  [actions](https://docs.aws.amazon.com/code-library/latest/ug/secrets-manager_code_examples_actions.md),
  [scenario](https://docs.aws.amazon.com/he_il/code-library/latest/ug/secrets-manager_example_secrets_manager_GettingStarted_073_section.html)
- **The CDK:** `Secret` creates `AWS::SecretsManager::Secret`, filled by
  `generateSecretString` (a template plus a generated key, with exclusions), by
  `secretObjectValue` (a JSON object of values), or left for CloudFormation to generate; it
  takes an encryption key, replica Regions and a removal policy. `addRotationSchedule` makes a
  `RotationSchedule` with a rotation Lambda or a hosted rotation (a serverless application for
  MySQL, PostgreSQL and others); `grantRead` across accounts writes a resource policy;
  `SecretTargetAttachment` adds a database's connection fields. Imports by name
  (`fromSecretNameV2`) or ARN read nothing at synthesis. The construct library's page mentions no
  custom resources.
  [aws_secretsmanager](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws%5Fsecretsmanager-readme.html)
- **Other services' secrets:** RDS can keep a database's master password in a secret it
  manages (`OwningService`), which AWS Emulator UI's RDS console already links to; AWS's console can't
  change such a secret's managing service.
  [manage_update-secret](https://docs.aws.amazon.com/secretsmanager/latest/userguide/manage_update-secret.html)

Tiers:

- **Core:** GetSecretValue, CreateSecret, PutSecretValue, ListSecrets, DescribeSecret,
  DeleteSecret (with and without recovery). The top of every count, the code library's
  scenario, and what the CDK's `Secret` does.
- **Common:** UpdateSecret (description, KMS key, value; the scenario uses it for a new value),
  RestoreSecret, ListSecretVersionIds and UpdateSecretVersionStage (seeing and restoring an
  earlier value), GetRandomPassword (how secrets get a value; the CDK's `generateSecretString`
  does it in CloudFormation), TagResource and UntagResource, RotateSecret and CancelRotateSecret
  (low counts, but every `addRotationSchedule` sets it up), BatchGetSecretValue (how some apps
  load several secrets at once), GetResourcePolicy (read-only, to see what `grantRead` wrote).
- **Rare or production-only:** PutResourcePolicy, DeleteResourcePolicy, ValidateResourcePolicy
  and ListResourcePolicies (cross-account access, meaningless with one account); replication to
  Regions and accounts (`ReplicateSecretToRegions`, `RemoveRegionsFromReplication`,
  `StopReplicationToReplica`, `AssociateCrossAccountReplica`, `DisassociateCrossAccountReplica`);
  managed external secrets (partner `Type` and metadata).

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack or their code wrote: find the secret by path or tag, read its value (often a
   JSON object: a database's username and password, an API key), and see its KMS key, tags and
   which service manages it (an RDS master password).
2. Copy a value out: one field (a password for `psql`), the whole value, the name or ARN, or a
   `{{resolve:secretsmanager:name:SecretString:key}}` reference or a CLI command to paste.
3. Seed test data before running code: create secrets with JSON fields, often a generated
   password or database credentials, with tags; several at once from JSON or `.env` lines they
   already have.
4. Change a value to steer the code (a new API key, an endpoint pointing at the instance) without
   retyping the rest of the JSON, then check the versions and go back to the previous value.
5. Reset state: delete a secret at once so the name can be used again (a re-deployed stack or a
   re-run seed script), restore one scheduled for deletion, delete several.
6. Watch rotation: see what `addRotationSchedule` configured, rotate now, and watch `AWSPENDING`
   become `AWSCURRENT` (and the rotation Lambda's logs in the CloudWatch Logs console).
7. Read an older version or a custom staging label, when the code asks for one.
8. Check the resource policy that `grantRead` or a `ResourcePolicy` wrote.

### How AWS presents it

Researched 2026-12-18 from the Secrets Manager user guide; items marked (unverified) come from
general knowledge of the console, not from a page read.

- **The list:** the Secrets page lists the Region's secrets; secrets scheduled for deletion are
  hidden unless Preferences (the gear) has "Show secrets scheduled for deletion". Columns
  (unverified): name, description, last retrieved.
  [manage_restore-secret](https://docs.aws.amazon.com/secretsmanager/latest/userguide/manage_restore-secret.html)
- **Search:** a plain search matches words in the name, description, tag keys and tag values,
  ignoring case and punctuation (`credsDatabase#892` becomes `creds`, `Database`, `892`).
  Filters: Name and the tag filters match the beginning, case-sensitively; Description matches
  words; Managed by (a partner), Owning service, Replicated secrets.
  [manage_search-secret](https://docs.aws.amazon.com/secretsmanager/latest/userguide/manage_search-secret.html)
- **Store a new secret** (a wizard): the type (Database credentials, Other type of secret, or
  Partner secret); the value as Key/value pairs or Plaintext (up to 65,536 bytes); the KMS key
  (`aws/secretsmanager`, or a customer managed key's ARN, or Add new key); then name,
  description, tags, resource permissions (Edit permissions), replication; then rotation
  (optional); then Review and Store, returning to the list.
  [create_secret](https://docs.aws.amazon.com/secretsmanager/latest/userguide/create_secret)
- **A secret's page:** an Overview tab whose Secret value section shows the value only on
  Retrieve secret value, then Edit; only the `AWSCURRENT` version is shown, and other versions
  need the CLI. Secret details with Actions, Edit description; a Tags tab (Edit tags); Edit
  permissions for the resource policy; a Rotation tab or section; a Replication tab. The
  managing service can't be changed. A Sample code section offers a snippet per language to
  copy. Whether the editor offers key/value and plaintext modes isn't described (unverified:
  it does, as in the wizard).
  [retrieving-secrets-console](https://docs.aws.amazon.com/secretsmanager/latest/userguide/retrieving-secrets-console.html),
  [manage_update-secret](https://docs.aws.amazon.com/secretsmanager/latest/userguide/manage_update-secret.html),
  [manage_update-secret-value](https://docs.aws.amazon.com/secretsmanager/latest/userguide/manage_update-secret-value.html),
  [hardcoded](https://docs.aws.amazon.com/secretsmanager/latest/userguide/hardcoded.html)
- **Versions:** a new value becomes `AWSCURRENT` and the old one `AWSPREVIOUS`; `AWSPENDING`
  marks a version during rotation; custom labels go on with the CLI. Up to 20 labels a version,
  no label on two versions; unlabelled versions are deprecated and removed past 100 (never
  within 24 hours). AWS advises against writing a value more than once every 10 minutes.
  [whats-in-a-secret](https://docs.aws.amazon.com/secretsmanager/latest/userguide/whats-in-a-secret.html)
- **Rotation:** a Rotation configuration section shows Rotation status; Edit rotation sets
  Automatic rotation, a schedule (a builder or a `rate()` or `cron()` expression, at most every
  four hours), an optional start time and window duration, "Rotate immediately when the secret
  is stored", and the rotation function. Rotate secret immediately works only once rotation is
  configured.
  [rotate-secrets_turn-on-for-other](https://docs.aws.amazon.com/secretsmanager/latest/userguide/rotate-secrets_turn-on-for-other.html),
  [rotate-secrets_now](https://docs.aws.amazon.com/secretsmanager/latest/userguide/rotate-secrets_now.html)
- **Delete:** Actions, Delete secret, a waiting period (at least 7 days), Schedule deletion; the
  console offers no immediate deletion (the CLI's `--force-delete-without-recovery` does). A
  replicated primary can't be deleted before its replicas. A version can't be deleted, only
  left without labels. **Cancel deletion** on the secret's page restores it.
  [manage_delete-secret](https://docs.aws.amazon.com/secretsmanager/latest/userguide/manage_delete-secret.html)

### How others present it

- **Google Cloud Secret Manager:** a secret's page has a Versions tab; each version has an
  Actions menu to disable, enable or destroy it, and a disabled version can't be read until
  enabled again. A new version is added from the list's Actions menu, typed or uploaded from a
  file. Worth taking: actions per version in its row; a value from a file.
  [view-secret-version](https://docs.cloud.google.com/secret-manager/docs/view-secret-version),
  [disable-secret-version](https://docs.cloud.google.com/secret-manager/docs/disable-secret-version),
  [add-secret-version](https://docs.cloud.google.com/secret-manager/docs/add-secret-version)
- **Azure Key Vault:** Secrets, Generate/Import, a name and value; selecting a secret lists its
  versions, and the current version's pane hides the value until Show Secret Value. Worth
  taking: little beyond what AWS Emulator UI does; Azure's copy button and content type are not
  described on the page read.
  [quick-create-portal](https://learn.microsoft.com/azure/key-vault/quick-create-portal)
- **Doppler (a secrets manager's dashboard):** a config's secrets as one list; a value type
  (JSON checks that the value parses); a history per secret from its row's menu; a modal to
  paste secrets already in `.env`, JSON or YAML form. Worth taking: paste `.env` or JSON to
  create several; check JSON as it's typed.
  [secrets](https://docs.doppler.com/docs/secrets),
  [importing-secrets](https://docs.doppler.com/docs/importing-secrets)
- **Desktop and web tools for Secrets Manager:** AWS Secrets Manager Explorer (Electron) is
  built to search and view secrets quickly and copy them to the clipboard, with favourites and
  profiles; awssecretsmanagerui lists secrets in a grid with many columns, searches every
  column, sorts, filters by tag, edits text values in place, and downloads and uploads binary
  values. Worth taking: copy first; search every column; binary download and upload.
  [aws-secrets-manager-explorer](https://awesome.ecosyste.ms/projects/github.com%2Fkevcodez%2Faws-secrets-manager-explorer),
  [awssecretsmanagerui](https://github.com/ledongthuc/awssecretsmanagerui)
- **LocalStack's resource browser:** Add a Secret (name, tags, KMS key, string), Display Secret,
  edit to add a new value, and Remove Selected from an Actions menu; rotation only from the CLI.
  [secretsmanager](https://docs.localstack.cloud/aws/services/secretsmanager/)

Not confirmed from docs: AWS's list columns, the value editor's modes on a secret's page, the
Sample code languages; Google's version columns; Azure's copy button.

Ideas ranked for a person running the emulator locally:

1. Copy everything: the whole value, each field of a JSON value (each with its own copy), the
   name, the ARN, a `{{resolve:secretsmanager:…}}` reference and a `get-secret-value` command
   (AWS's Sample code, Secrets Manager Explorer's clipboard). Nested JSON formatted.
2. Search the list as AWS does (words in name, description and tags), plus name prefix and tag
   filters; columns for tags, owning service and rotation; a toggle for scheduled secrets
   (AWS's search and Preferences, awssecretsmanagerui's grid).
3. Edit in place: the current value prefilled in the key/value editor, so one field changes;
   description, KMS key (chosen from the instance's keys) and tags editable (AWS's Actions and
   Edit tags).
4. Generate a value: a Generate password button (`GetRandomPassword` with length and
   exclusions) in the value editor, and a database credentials template (AWS's wizard, the CDK's
   `generateSecretString`).
5. Versions you can open: read any version's value, restore an earlier one by moving
   `AWSCURRENT`, add or remove a custom label, each from the version's row (Google's per-version
   actions); better than AWS's console, which shows only `AWSCURRENT`.
6. Delete for local use: "delete now" offered first, several at once, restore a scheduled one
   (AWS's Cancel deletion, LocalStack's Remove Selected).
7. Rotation section: status, the Lambda (linked to the Lambda console), schedule, last and next
   rotation, Rotate now, and the versions refreshing while `AWSPENDING` exists (AWS).
8. Create several from pasted JSON or `.env` lines, and a binary value from a file (Doppler,
   Google, awssecretsmanagerui).
9. The resource policy, read-only (AWS's Overview tab).

### Probe

**Run 2026-12-19 on 1.0.1296** (the script below, and a short check of a tagged secret's list entry):

- List entries carry `Tags` (checked on a tagged secret), `SecretVersionsToStages`, `CreatedDate`;
  `OwningService` and `RotationEnabled` are absent on a secret nobody rotates, so the console's
  columns show "—" for them, as built.
- `AWSPREVIOUS` follows a new value; a third value leaves the first version with no stages
  (listed only with `IncludeDeprecated`). Moving `AWSCURRENT` back (Make current) needs
  `RemoveFromVersionId` and moves `AWSPREVIOUS`, as AWS.
- RotateSecret with no function fails with `InvalidRequestException`; with a missing Lambda,
  `AccessDeniedException`: no `AWSPENDING` version appears and `RotationEnabled` stays off.
- A resource policy validates, puts, reads and deletes; GetResourcePolicy after delete answers no
  `ResourcePolicy`. A customer key is reported as given (`alias/…`); absent for the default key.
- Deletion: the window must be 7 to 30 days; a scheduled secret hides from the list, can't be
  read or reused by name until restored; a forced delete frees the name at once (a new suffix).
- A CloudFormation secret with `GenerateSecretString` gets its JSON with the generated password.

What the probe was written to look for, from the model and AWS's docs:

- `CreateSecret`: an ARN ending in a hyphen and six random characters; `ResourceExistsException`
  for a name in use; both a string and a binary value refused; a secret with no value (no
  versions, and `GetSecretValue` failing); a customer managed key by alias, and what `KmsKeyId`
  `DescribeSecret` then reports (absent for the default key?).
- `SecretId` as a name, a full ARN and a partial ARN.
- `ListSecrets`: whether entries carry tags, `SecretVersionsToStages`, `KmsKeyId` and
  `OwningService` as on AWS; each filter (name and tags by prefix, case-sensitive; description
  by words; `all`; negation with `!`); `SortBy` and `SortOrder`; `NextToken` paging; scheduled
  secrets only with `IncludePlannedDeletion`.
- Values: `LastAccessedDate` set by a read (a date, on AWS rounded to the day); binary values
  round-tripping as base64; `GetSecretValue` by stage and version ID, failing for an unknown
  stage.
- Labels: `AWSPREVIOUS` following `AWSCURRENT` on `PutSecretValue`; a third version leaving the
  first without labels (listed only with `IncludeDeprecated`); a custom stage that leaves
  `AWSCURRENT` alone; `UpdateSecretVersionStage` moving `AWSCURRENT` back (and `AWSPREVIOUS`
  with it), refusing a move without `RemoveFromVersionId`; a custom label.
- `ClientRequestToken`: the same token and value make no new version; another value fails.
- `UpdateSecret`: a description alone makes no version, a value does; the KMS key changes.
- `BatchGetSecretValue`: a missing ID reported in `Errors`; filters instead of IDs.
- `GetRandomPassword`: 32 characters by default; exclusions and `RequireEachIncludedType` kept.
- Tags and the resource policy: put, get, delete; `ValidateResourcePolicy`'s output.
- Rotation: `RotateSecret` without a Lambda refused; with a missing Lambda, whether
  `RotationEnabled` turns on and an `AWSPENDING` version stays; `CancelRotateSecret`. A real
  rotation Lambda is left for a later probe, since it needs the Lambda console's runtime.
- Deletion: a window under 7 days, or a window with `ForceDeleteWithoutRecovery`, refused;
  `DeletedDate` set; the value unreadable and the name not reusable while scheduled;
  `RestoreSecret`; a forced delete freeing the name, and the new secret getting a new ARN suffix.
- CloudFormation: a secret with `GenerateSecretString` gets a generated value as the template
  asks (the CDK's `generateSecretString`), whether it carries `aws:cloudformation:*` tags, and
  whether deleting the stack deletes the secret at once or schedules it (which decides whether a
  re-deploy can reuse the name).
- Replication on a one-Region instance: what `ReplicateSecretToRegions` does.

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes Secrets Manager on a throwaway emulator: the core and common
# operations in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-secretsmanager.sh
set -uo pipefail

sm() { aws secretsmanager "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
tmp="$(mktemp -d)"

step "CreateSecret: a JSON string with a description and tags"
sm create-secret --name app/dev/db --description "Database credentials" \
  --secret-string '{"username":"admin","password":"pw1","host":"localhost","port":5432}' \
  --tags Key=team,Value=x Key=env,Value=dev
check "ARN ends in the name, a hyphen and six random characters; a VersionId is returned"

step "CreateSecret: plain text, a binary value, and one more under another path"
sm create-secret --name app/dev/api-key --secret-string plain-token
printf '\x00\x01\x02binary' >"$tmp/bin"
sm create-secret --name app/dev/cert --secret-binary "fileb://$tmp/bin"
sm create-secret --name app/prod/db --secret-string '{"username":"prod"}' \
  --description "Production copy" --tags Key=env,Value=prod

step "CreateSecret on an existing name (AWS: ResourceExistsException)"
sm create-secret --name app/dev/db --secret-string x

step "CreateSecret with both SecretString and SecretBinary (AWS: InvalidParameterException)"
sm create-secret --name both --secret-string x --secret-binary "fileb://$tmp/bin"

step "CreateSecret with no value at all (AWS: a secret with no versions)"
sm create-secret --name app/dev/empty
sm describe-secret --secret-id app/dev/empty --query VersionIdsToStages
sm get-secret-value --secret-id app/dev/empty
check "GetSecretValue on a secret with no versions fails with ResourceNotFoundException"

step "CreateSecret with a customer managed KMS key by alias"
key="$(aws kms create-key --output json | jq -r .KeyMetadata.KeyId)"
aws kms create-alias --alias-name alias/probe-secrets --target-key-id "$key"
sm create-secret --name app/dev/with-key --secret-string x --kms-key-id alias/probe-secrets
sm describe-secret --secret-id app/dev/with-key --query KmsKeyId
check "KmsKeyId is the key's ARN or alias as AWS reports it; absent for the default key"

step "DescribeSecret: every field, never the value"
sm describe-secret --secret-id app/dev/db
check "Name, ARN, Description, Tags, CreatedDate, LastChangedDate, VersionIdsToStages present"
check "no LastAccessedDate yet; no KmsKeyId for the default key; RotationEnabled absent or false"

step "SecretId forms: name, full ARN, partial ARN (without the six characters)"
arn="$(aws secretsmanager describe-secret --secret-id app/dev/db --output json | jq -r .ARN)"
sm describe-secret --secret-id "$arn" --query Name
sm describe-secret --secret-id "${arn%-??????}" --query Name

step "ListSecrets: default (no deleted secrets), with every field"
sm list-secrets --query 'SecretList[].[Name,Description,LastChangedDate,LastAccessedDate]'
sm list-secrets --query 'SecretList[0]'
check "list entries carry Tags, SecretVersionsToStages, KmsKeyId, CreatedDate like DescribeSecret"

step "ListSecrets filters: name (prefix, case-sensitive), description, tag-key, tag-value, all"
sm list-secrets --filters Key=name,Values=app/dev --query 'SecretList[].Name'
sm list-secrets --filters Key=name,Values=dev --query 'SecretList[].Name'
check "AWS: name matches the beginning, so 'dev' finds nothing"
sm list-secrets --filters Key=name,Values=App --query 'SecretList[].Name'
check "AWS: name is case-sensitive, so 'App' finds nothing"
sm list-secrets --filters Key=description,Values=production --query 'SecretList[].Name'
check "AWS: description matches words, case-insensitive"
sm list-secrets --filters Key=tag-key,Values=env --query 'SecretList[].Name'
sm list-secrets --filters Key=tag-value,Values=prod --query 'SecretList[].Name'
sm list-secrets --filters Key=all,Values=prod --query 'SecretList[].Name'
sm list-secrets --filters 'Key=name,Values=!app/prod' --query 'SecretList[].Name'
check "AWS: a leading ! negates a filter value"

step "ListSecrets: sort and pagination"
sm list-secrets --sort-order desc --query 'SecretList[].Name'
sm list-secrets --sort-by name --sort-order asc --query 'SecretList[].Name'
check "SortBy is a newer member; the CLI may not know it yet"
page1="$(aws secretsmanager list-secrets --max-results 2 --no-paginate --output json)"
echo "$page1" | jq '{names:[.SecretList[].Name],NextToken}'
token="$(echo "$page1" | jq -r .NextToken)"
if [ "$token" != null ]; then
  aws secretsmanager list-secrets --max-results 2 --next-token "$token" --no-paginate \
    --output json | jq '[.SecretList[].Name]'
else
  check "no NextToken at MaxResults 2"
fi

step "GetSecretValue: the current version; LastAccessedDate set after"
sm get-secret-value --secret-id app/dev/db
sm describe-secret --secret-id app/dev/db --query LastAccessedDate
check "AWS: LastAccessedDate is a date, rounded to the day"
sm get-secret-value --secret-id app/dev/cert --query '{bin:SecretBinary,str:SecretString}'
check "SecretBinary is base64 of the bytes put; SecretString absent"

step "PutSecretValue: a new version takes AWSCURRENT, the old one AWSPREVIOUS"
v1="$(aws secretsmanager describe-secret --secret-id app/dev/db --output json |
  jq -r '.VersionIdsToStages | to_entries[0].key')"
sm put-secret-value --secret-id app/dev/db \
  --secret-string '{"username":"admin","password":"pw2","host":"localhost","port":5432}'
sm describe-secret --secret-id app/dev/db --query VersionIdsToStages
sm list-secret-version-ids --secret-id app/dev/db
check "two versions: the new one AWSCURRENT, v1 AWSPREVIOUS; each with CreatedDate"

step "GetSecretValue by stage and by version ID"
sm get-secret-value --secret-id app/dev/db --version-stage AWSPREVIOUS --query SecretString
sm get-secret-value --secret-id app/dev/db --version-id "$v1" --query '[SecretString,VersionStages]'
sm get-secret-value --secret-id app/dev/db --version-stage NOPE
check "an unknown stage fails with ResourceNotFoundException"

step "PutSecretValue: a third version; the first loses AWSPREVIOUS and is deprecated"
sm put-secret-value --secret-id app/dev/db --secret-string '{"username":"admin","password":"pw3"}'
sm list-secret-version-ids --secret-id app/dev/db --query 'Versions[].[VersionId,VersionStages]'
sm list-secret-version-ids --secret-id app/dev/db --include-deprecated \
  --query 'Versions[].[VersionId,VersionStages]'
check "without IncludeDeprecated, v1 (no stages) is left out; with it, v1 shows with []"

step "PutSecretValue with ClientRequestToken: idempotent, then a conflict"
tok=11111111-2222-3333-4444-555555555555
sm put-secret-value --secret-id app/dev/api-key --secret-string token-2 \
  --client-request-token "$tok"
sm put-secret-value --secret-id app/dev/api-key --secret-string token-2 \
  --client-request-token "$tok"
check "the same token and value return the same VersionId, no new version"
sm put-secret-value --secret-id app/dev/api-key --secret-string other \
  --client-request-token "$tok"
check "the same token with another value fails with ResourceExistsException"

step "PutSecretValue with a custom stage only (AWS: AWSCURRENT stays where it was)"
sm put-secret-value --secret-id app/dev/api-key --secret-string staged --version-stages MyLabel
sm describe-secret --secret-id app/dev/api-key --query VersionIdsToStages
sm get-secret-value --secret-id app/dev/api-key --query SecretString
check "the current value is still token-2"

step "UpdateSecretVersionStage: roll back by moving AWSCURRENT to the previous version"
cur="$(aws secretsmanager get-secret-value --secret-id app/dev/db --output json | jq -r .VersionId)"
prev="$(aws secretsmanager get-secret-value --secret-id app/dev/db --version-stage AWSPREVIOUS \
  --output json | jq -r .VersionId)"
sm update-secret-version-stage --secret-id app/dev/db --version-stage AWSCURRENT \
  --move-to-version-id "$prev" --remove-from-version-id "$cur"
sm describe-secret --secret-id app/dev/db --query VersionIdsToStages
check "AWS: AWSPREVIOUS moves to the version AWSCURRENT left"
sm update-secret-version-stage --secret-id app/dev/db --version-stage AWSCURRENT \
  --move-to-version-id "$cur"
check "without RemoveFromVersionId while AWSCURRENT is elsewhere: InvalidParameterException"
sm update-secret-version-stage --secret-id app/dev/db --version-stage Pinned \
  --move-to-version-id "$v1"
sm list-secret-version-ids --secret-id app/dev/db --query 'Versions[].[VersionId,VersionStages]'

step "UpdateSecret: description only (no new version), then a value (a new version)"
before="$(aws secretsmanager list-secret-version-ids --secret-id app/dev/api-key \
  --include-deprecated --output json | jq '.Versions | length')"
sm update-secret --secret-id app/dev/api-key --description "Now described"
sm update-secret --secret-id app/dev/api-key --secret-string token-3
after="$(aws secretsmanager list-secret-version-ids --secret-id app/dev/api-key \
  --include-deprecated --output json | jq '.Versions | length')"
echo "versions before: $before, after: $after"
check "only the value update adds a version"
sm update-secret --secret-id app/dev/api-key --kms-key-id alias/probe-secrets
sm describe-secret --secret-id app/dev/api-key --query '[Description,KmsKeyId]'

step "BatchGetSecretValue: by IDs (one missing), then by filter"
sm batch-get-secret-value --secret-id-list app/dev/db app/dev/api-key missing \
  --query '{values:SecretValues[].[Name,SecretString],errors:Errors}'
check "the missing ID is in Errors, not a failure of the whole call"
sm batch-get-secret-value --filters Key=name,Values=app/dev --query 'SecretValues[].Name'
check "at most 20 IDs; IDs and filters together are refused"

step "GetRandomPassword: defaults, then constraints"
sm get-random-password
sm get-random-password --password-length 16 --exclude-punctuation --require-each-included-type
sm get-random-password --password-length 8 --exclude-characters abcdefABCDEF0123456789
check "default length 32; exclusions honoured; RequireEachIncludedType honoured"

step "TagResource, UntagResource"
sm tag-resource --secret-id app/dev/db --tags Key=owner,Value=probe
sm untag-resource --secret-id app/dev/db --tag-keys team
sm describe-secret --secret-id app/dev/db --query Tags

step "Resource policy: validate, put, get, delete"
cat >"$tmp/policy.json" <<EOF
{"Version":"2012-10-17","Statement":[{"Effect":"Allow",
"Principal":{"AWS":"arn:aws:iam::000000000000:root"},
"Action":"secretsmanager:GetSecretValue","Resource":"*"}]}
EOF
sm validate-resource-policy --secret-id app/dev/db --resource-policy "file://$tmp/policy.json"
sm put-resource-policy --secret-id app/dev/db --resource-policy "file://$tmp/policy.json" \
  --block-public-policy
sm get-resource-policy --secret-id app/dev/db
sm delete-resource-policy --secret-id app/dev/db
sm get-resource-policy --secret-id app/dev/db
check "after delete, GetResourcePolicy returns no ResourcePolicy"

step "RotateSecret with no rotation function (AWS: InvalidRequestException)"
sm rotate-secret --secret-id app/dev/api-key
step "RotateSecret with a missing Lambda (AWS: fails; rotation stays off or reports failure)"
sm rotate-secret --secret-id app/dev/api-key \
  --rotation-lambda-arn arn:aws:lambda:us-east-1:000000000000:function:missing \
  --rotation-rules AutomaticallyAfterDays=30
sm describe-secret --secret-id app/dev/api-key \
  --query '[RotationEnabled,RotationLambdaARN,RotationRules,NextRotationDate,VersionIdsToStages]'
check "does an AWSPENDING version appear and stay? Does RotationEnabled turn on?"
sm cancel-rotate-secret --secret-id app/dev/api-key
sm describe-secret --secret-id app/dev/api-key --query '[RotationEnabled,VersionIdsToStages]'

step "DeleteSecret with a recovery window out of range (AWS: 7 to 30 days)"
sm delete-secret --secret-id app/prod/db --recovery-window-in-days 3
sm delete-secret --secret-id app/prod/db --recovery-window-in-days 7 \
  --force-delete-without-recovery
check "both fail with InvalidParameterException"

step "DeleteSecret with a 7-day window: DeletionDate, hidden from the list, value unreadable"
sm delete-secret --secret-id app/prod/db --recovery-window-in-days 7
sm describe-secret --secret-id app/prod/db --query DeletedDate
sm list-secrets --query 'SecretList[].Name'
sm list-secrets --include-planned-deletion --query 'SecretList[].[Name,DeletedDate]'
sm get-secret-value --secret-id app/prod/db
check "GetSecretValue and PutSecretValue fail with InvalidRequestException while scheduled"
sm create-secret --name app/prod/db --secret-string again
check "the name can't be reused while scheduled (InvalidRequestException)"

step "RestoreSecret, then ForceDeleteWithoutRecovery, then reuse the name"
sm restore-secret --secret-id app/prod/db
sm get-secret-value --secret-id app/prod/db --query SecretString
sm delete-secret --secret-id app/prod/db --force-delete-without-recovery
sm describe-secret --secret-id app/prod/db
sm create-secret --name app/prod/db --secret-string again
check "AWS: the name may be unusable for a moment after a forced delete (eventual)"
sm describe-secret --secret-id app/prod/db --query ARN
check "the re-created secret has a different six-character ARN suffix"

step "ReplicateSecretToRegions (rare; what does a one-region instance do?)"
sm replicate-secret-to-regions --secret-id app/dev/db --add-replica-regions Region=eu-west-1
sm describe-secret --secret-id app/dev/db --query '[PrimaryRegion,ReplicationStatus]'
sm remove-regions-from-replication --secret-id app/dev/db --remove-replica-regions eu-west-1

step "CloudFormation: a secret with GenerateSecretString, as the CDK's generateSecretString makes"
cat >"$tmp/stack.json" <<'EOF2'
{"Resources":{"Generated":{"Type":"AWS::SecretsManager::Secret","Properties":{
"Name":"stack/generated","GenerateSecretString":{"SecretStringTemplate":"{\"username\":\"app\"}",
"GenerateStringKey":"password","PasswordLength":20,"ExcludePunctuation":true}}}}}
EOF2
aws cloudformation create-stack --stack-name probe-secrets --template-body "file://$tmp/stack.json"
aws cloudformation wait stack-create-complete --stack-name probe-secrets 2>&1
sm get-secret-value --secret-id stack/generated --query SecretString
check "a JSON object with username app and a 20-character password with no punctuation"
sm describe-secret --secret-id stack/generated --query Tags
check "does it carry aws:cloudformation:* tags, linking it to its stack? (unverified on AWS)"
aws cloudformation delete-stack --stack-name probe-secrets
aws cloudformation wait stack-delete-complete --stack-name probe-secrets 2>&1
sm describe-secret --secret-id stack/generated --query '[Name,DeletedDate]'
check "after the stack goes: gone at once, or scheduled for deletion? (decides a re-deploy)"

step "What's left"
sm list-secrets --include-planned-deletion --query 'SecretList[].[Name,DeletedDate]'
rm -rf "$tmp"
```

## Plan

### Operations

Every call goes through `sdkCall` (typed, from the renderer); none needs an **engine** method.
Values cross as text, and a binary value as base64 (`Jsonified`), within the 65,536-byte limit,
so no body is too big for a JSON call. Nothing here rests on the probe unless it says so; the
probe hasn't run, and each check named below is in the Probe section's list.

**Core**

| Operation | Page | For |
| --- | --- | --- |
| ListSecrets | Secrets | already there; now searched, with more columns (1) |
| DescribeSecret | the secret's page | already there; now owning service, rotation, labels (2) |
| GetSecretValue | the secret's page | Reveal value, already there; now any version; prefills Edit |
| CreateSecret | Secrets (Create secret) | already there; now tags, binary, generated values (3) |
| PutSecretValue | the secret's page (Edit value) | already there; now prefilled with the value |
| DeleteSecret | Secrets, the secret's page | already there; now "Delete now" first, and several |

**Common**

| Operation | Page | For |
| --- | --- | --- |
| RestoreSecret | Secrets, the secret's page | already there on the page; now on a row too |
| UpdateSecret | the secret's page (Edit details) | description and KMS key |
| TagResource, UntagResource | the secret's page (Tags) | add, change, remove tags |
| ListSecretVersionIds | the secret's page (Versions) | already there; now rows with actions |
| UpdateSecretVersionStage | the secret's page (Versions) | Make current; add, remove a label |
| GetRandomPassword | the value editor | Generate password (4) |
| RotateSecret, CancelRotateSecret | the secret's page (Rotation) | set up, Rotate now, off (5) |
| GetResourcePolicy | the secret's page (Resource policy) | read-only, formatted |
| (KMS's keys and aliases) | the value editor | choose a key, through `api/kms` |
| (Lambda's functions) | the secret's page (Rotation) | choose the function, `api/lambda` |

1. Searched in the page, by words in name, description and tags, over the list already read
   (every page, `IncludePlannedDeletion`); columns for tags, owning service and rotation. Tags
   and owning service in the list wait on the probe's "list entries carry Tags … like
   DescribeSecret"; without them those columns are left out rather than filled by a
   DescribeSecret per secret.
2. Also the name in the heading and breadcrumb when the page is opened by ARN, and
   `VersionIdsToStages`.
3. Tags; a binary value read from a chosen file; a generated password; a database credentials
   template; the KMS key chosen from the instance's keys.
4. Length, excluded characters, character types, and each type required; into one field or the
   whole value.
5. A Lambda chosen from the instance's functions, a schedule; Rotate now; Turn off. How the
   emulator rotates waits on the probe's rotation checks.

**Left out**, reachable from the generic console and the catalog (ontology rule 12):

- `PutResourcePolicy`, `DeleteResourcePolicy`, `ValidateResourcePolicy`,
  `ListResourcePolicies`: cross-account access means nothing with one account locally; rare.
  The policy is shown read-only.
- Replication (`ReplicateSecretToRegions`, `RemoveRegionsFromReplication`,
  `StopReplicationToReplica`, `AssociateCrossAccountReplica`, `DisassociateCrossAccountReplica`):
  production-only, and what they do on a one-Region instance waits on the probe.
- `BatchGetSecretValue`: only Layout D uses it; its `Errors` and filters wait on the probe.
- Managed external secrets (`Type`, `ExternalSecretRotationMetadata`): a partner's secrets mean
  nothing on a local instance.
- `ClientRequestToken`: the SDK fills it in; nothing a person needs to type.
- Saving a binary value to a file: it would need a save dialog in the main process (a bridge
  method, as `s3.download` has). The page copies it as base64 instead; a later iteration can
  add the save.
- Creating many secrets at once from pasted JSON or `.env` lines: Paste in the key/value editor
  fills one secret's fields; one secret per line is a later iteration.

### Workflows

- See what a stack or code wrote: search "dev db" or a tag value, open the secret, Reveal value
  (a key/value table for a flat JSON object, formatted JSON for nested, base64 for binary),
  with its KMS key, tags, owning service and rotation beside it (ListSecrets, DescribeSecret,
  GetSecretValue), on Secrets and the secret's page.
- Copy a value out: a copy button on each field, on the whole value, the name, the ARN, each
  field's `{{resolve:secretsmanager:<name>:SecretString:<key>}}` reference, and a
  `get-secret-value` command with the instance's endpoint (GetSecretValue), on the secret's page.
- Seed test data: Create secret with key/value pairs (typed, or pasted as `.env` lines or a JSON
  object), plain text, or a binary file; Generate password into a field; a database credentials
  template (username, password, engine, host, port, dbname); tags; a KMS key from the
  instance's keys (CreateSecret, GetRandomPassword, KMS ListKeys), on Secrets.
- Change a value: Edit value opens the editor prefilled with the current value, change one field,
  save (GetSecretValue, PutSecretValue); the new version appears with `AWSCURRENT`, the old one
  with `AWSPREVIOUS`, on the secret's page.
- Go back to an earlier value: in Versions, Show value on a row, then Make current, which
  confirms first, naming the version it replaces (GetSecretValue with `VersionId`,
  UpdateSecretVersionStage moving `AWSCURRENT`), on the secret's page. Whether `AWSPREVIOUS`
  follows waits on the probe's label checks.
- Read a custom label: add a label to a version, or remove one; removing a version's last label
  is **destructive** (the version is deprecated, and AWS removes deprecated versions past 100)
  and confirms (UpdateSecretVersionStage), on the secret's page.
- Edit details and tags: description and KMS key (UpdateSecret); tags added, changed, removed
  (TagResource, UntagResource); on the secret's page.
- Reset state: Delete, with "Delete now, without recovery" offered first so the name is free at
  once, or a recovery window of 7 to 30 days; tick several secrets in the list and delete them,
  one call each, with a summary of what failed (DeleteSecret). **Destructive**: each confirms
  first, naming the secrets and how they go. Restore a scheduled one from its row or its page
  (RestoreSecret). A toggle hides secrets scheduled for deletion; on Secrets and the secret's
  page.
- Watch rotation: Rotation shows status, the Lambda (a link to the Lambda console), the schedule,
  last and next rotation; Rotate now (RotateSecret with `RotateImmediately`); Edit rotation (a
  function from the instance's Lambda functions, `rate()` or `cron()`, window); Turn off
  (CancelRotateSecret, confirms). While a version carries `AWSPENDING`, the page **polls**
  DescribeSecret and ListSecretVersionIds every 2 seconds, and stops when the label is gone or
  after a minute, saying rotation hasn't finished. All of this waits on the probe's rotation
  checks.
- Check the resource policy: Resource policy shows it as formatted JSON, or says there is none
  (GetResourcePolicy), on the secret's page.

Rotation polls, and so does a forced deletion: for a second or two after `DeleteSecret` with
`ForceDeleteWithoutRecovery` answers, the emulator's `ListSecrets` (with
`IncludePlannedDeletion`) still returns the secret, with a `DeletedDate` and nothing else to tell
it from a scheduled one (seen on 1.0.1296 by the smoke test; AWS documents the forced deletion as
asynchronous too). So the call re-reads the list every 500 ms until the secret is gone, for at
most 30 s, before the list refreshes (`src/api/secretsmanager/unlisted.ts`).

### Layouts

Every layout keeps both routes, `/secretsmanager` and `/secretsmanager/$secret` (the RDS
console's connect card opens the second by ARN), and the smoke test's `11-secret` step. Every
layout also shows the secret's name, not its ARN, in the heading and breadcrumb, and can link a
CloudFormation stack's `AWS::SecretsManager::Secret` to the secret's page (one line in
`features/cloudformation/resource-pages.ts`).

**A. Today's pages, extended (recommended).** Secrets (`/secretsmanager`, `?q=` for the
search and `?scheduled=hide`, so both survive a reload) gains a search box, a "Show scheduled
for deletion" switch, columns for tags, managed by and rotation, checkboxes with Delete, and
Restore on scheduled rows. The secret's page (`/secretsmanager/$secret`) stays one scrolling
page, its sections in order of use: Value (Reveal, copy per field, Edit value), References
(name, ARN, `resolve` per field, CLI command, each with a copy button), Details (Edit details),
Tags (Edit tags), Versions (Show value, Make current, labels per row), Rotation, Resource
policy. The left panel still lists "Secrets". Serves finding, reading, copying and editing in
the places people already look; Versions and Rotation sit below the fold on a long page.
Resembles today's console and Lambda's function page (sections, dialogs). No new component
(table, checkbox, switch, dialog, dropdown-menu exist). About 9 new files (value editor,
generate password, references, versions, rotation, tags editor, edit details dialog, resource
policy, list search), 7 changed.

```
Secrets Manager                                                 [Create secret]
[Search name, description, tags: dev db      ]  [x] Show scheduled for deletion
[Delete 2 secrets]
+-------------------------------------------------------------------------------+
| [ ] Name               Description      Tags        Managed by  Rotation  Changed
| [x] app/dev/api-key    API token        env=dev                 Off       12-17
| [x] app/dev/db         Database creds   env=dev +1  rds         On        12-18
| [ ] app/prod/db        Production copy  env=prod                Off       12-16
| [ ] old/thing  (Scheduled for deletion)                         [Restore] 12-10
+-------------------------------------------------------------------------------+
```

```
Secrets Manager > app/dev/db                        [Rotate now] [Delete] [Restore]
arn:aws:secretsmanager:us-east-1:000000000000:secret:app/dev/db-Ab12Cd [copy]
Value                                                  [Hide value] [Edit value]
| username | admin       [copy] [copy resolve] |
| password | ********    [copy] [copy resolve] |    [Copy whole value]
References: name [copy] · ARN [copy] · get-secret-value command [copy]
Details   description, KMS key, created, changed, accessed     [Edit details]
Tags      env=dev  team=x                                      [Edit tags]
Versions
| 3HL4kq…  AWSCURRENT   12-18 10:02                    [Show value]           |
| V1J83h…  AWSPREVIOUS  12-17 09:40                    [Show value] [Make current] [Labels]
Rotation  On · every 30 days · lambda: rotate-db · next 01-17  [Edit] [Turn off]
Resource policy   none
```

**B. A secret's page with tabs, as AWS's console.** Secrets as in A. The secret's page becomes
tabs, kept in `?tab=`: Overview (value, references, details), Versions, Rotation, Tags,
Resource policy. The left panel is unchanged. Serves a secret with long version lists or a
rotation setup, each with the whole screen; comparing an old version with the current value,
or checking rotation's effect on versions, means switching tabs. Resembles RDS's database page
and Cognito's user pool page. No new component (tabs exist). About 10 new files, 7 changed.

```
Secrets Manager > app/dev/db                                    [Delete] [Restore]
arn:aws:secretsmanager:…:secret:app/dev/db-Ab12Cd [copy]
Overview | Versions | Rotation | Tags | Resource policy
+-------------------------------------------------------------------------------+
| Version   Labels                 Created                                      |
| 3HL4kq…   AWSCURRENT             12-18 10:02   [Show value]                   |
| V1J83h…   AWSPREVIOUS            12-17 09:40   [Show value] [Make current]    |
| 9zQw1x…   (no label)             12-16 08:12   [Show value] [Add label]       |
+-------------------------------------------------------------------------------+
```

**C. A panel beside the list, as SSM's parameters.** Secrets (`/secretsmanager?name=…`) shows
the chosen secret in a panel at the side: its value (Reveal, copy per field, Edit value),
references, details and tags. "Open" leads to the secret's page, which keeps Versions,
Rotation, Resource policy and Delete. The left panel is unchanged. Serves browsing many secrets
and copying from each without leaving the list, which is the top use case; a secret's work is
split between two places, and a narrow window squeezes the panel. Resembles SSM's Parameter
Store and S3's object panel. No new component (SSM's panel is a plain aside). About 11 new
files, 7 changed.

```
Secrets Manager                                                 [Create secret]
[Search: dev                 ]  [x] Show scheduled for deletion
+-----------------------------------------+ +-----------------------------------+
| Name             Tags       Changed     | | app/dev/db               [x] [Open]
| app/dev/api-key  env=dev    12-17       | | username  admin           [copy]  |
| app/dev/db       env=dev +1 12-18   <   | | password  ********        [copy]  |
| app/prod/db      env=prod   12-16       | | [Copy value] [Copy ARN] [Edit]    |
|                                         | | KMS: aws/secretsmanager · env=dev |
+-----------------------------------------+ +-----------------------------------+
```

**D. One table of values, as Doppler.** Secrets lists secrets as today, with a "Show values"
switch: on, each visible secret's value is read in pages of 20 (`BatchGetSecretValue`) and a
flat JSON object unfolds into a row per field, each with copy and edit in place. The secret's
page keeps Versions, Rotation, Tags and Resource policy. The left panel is unchanged. Serves
comparing and copying values across many secrets at once (every `app/dev/*` password); it
reveals many values with one switch, which today's Reveal-per-secret avoids on purpose, rests
on `BatchGetSecretValue`'s unprobed `Errors`, and is unlike every other AWS Emulator UI console.
Resembles CloudFront KeyValueStore's key list most closely. No new component. About 10 new
files, 8 changed.

```
Secrets Manager                          [x] Show values           [Create secret]
[Search: app/dev            ]
+-------------------------------------------------------------------------------+
| Secret / field        Value                                                   |
| app/dev/api-key       plain-token                         [copy] [edit]       |
| app/dev/db                                                [open]              |
|   username            admin                               [copy] [edit]       |
|   password            pw1                                 [copy] [edit]       |
|   port                5432                                [copy] [edit]       |
+-------------------------------------------------------------------------------+
```

Recommended: **A**. It keeps every route, the RDS link and the smoke test's step, needs no new
component or engine method, and puts the top use cases (find, reveal, copy, edit one field) on
the page people already open; C's panel can be added later if browsing many secrets proves
slow.

### Needs permission

- No new `@aws-sdk/client-*` package: `@aws-sdk/client-secrets-manager` (3.1184.0, an engine dev
  dependency) and the `SecretsManager` namespace in `src/engine/src/sdk.ts` already exist.
- No new dependency, no shadcn component to add with `just dev-add-ui`, and no new protocol method
  in any layout.
- No new ontology term or rule: secret, version, staging label, rotation and resource policy
  are AWS's own words.
- Two design points with a security side, below in Decision: copying values to the
  clipboard, and reading a chosen file's bytes in the renderer for a binary value.

### Decision

2026-12-18: Andrew approved the research, and chose the recommended layout for this console
("Build with those", 18:23 UTC). The session that ran the plan settled the smaller questions with
the safer choice, and he said to build:

- **Layout A**, today's pages extended: Secrets (`/secretsmanager`, with `?q=` and
  `?scheduled=hide`) and the secret's page (`/secretsmanager/$secret`), one scrolling page.
- **Copying values:** copy buttons may put a secret's value (the whole value, or one field) on
  the clipboard, but only when the person presses that button; nothing is ever copied on its
  own. The app already allows clipboard writes for copy buttons, and never reads.
- **No binary values from files:** the renderer doesn't read a chosen file's bytes. Values are
  text and JSON only; a binary value is shown and copied as base64, and storing one is left to
  the generic console.
- **Delete keeps a recovery window as the default** (30 days, the undoable choice). "Delete now,
  without recovery" is a clearly marked switch in the same confirmation, which then confirms as
  Delete now.
- **Secrets scheduled for deletion stay visible** in the list, marked, with Restore on their
  row; the "Show secrets scheduled for deletion" switch can hide them (`?scheduled=hide`).
- **Build doesn't wait for the probe.** Versions' labels and rotation are built on AWS's
  documented behaviour; the probe's checks say where the emulator differs.

No new package, component, protocol method or ontology term.

## Build

2026-12-18, iteration 1 (Layout A).

Files added (all under `src/frontend/`):

- `src/api/secretsmanager/changes.ts`: plain logic for tags (`tagChanges`: what to untag and
  tag) and staging labels (`moveStageTo`, `removeStage`, `stageProblem`, `rotationPending`).
- `src/features/secretsmanager/value-draft.ts`: the value editor's drafts (moved out of
  `secret-value-field.tsx`), `draftFromValue` (pairs only for a JSON object of strings, so a
  number or a nested object isn't turned into text), `withDatabaseCredentials`, the 65,536-byte
  limit, and `valueView` (fields, formatted JSON, or text).
- `src/features/secretsmanager/references.ts`: `{{resolve:secretsmanager:…}}` references and the
  `get-secret-value` command (the run folder's config and keys, as ECR's push commands).
- `src/features/secretsmanager/list.ts`: search (every word in the name, description or tags,
  ignoring case and punctuation), the scheduled filter, the recovery window's check, and
  `deletionPlan` (a recovery window skips secrets already scheduled; Delete now deletes all).
- `src/features/secretsmanager/rotation.ts`: the schedule in words, a Lambda ARN's function
  name, the rotation form and what RotateSecret takes from it, and the one-minute poll.
- `src/features/secretsmanager/password-options.ts`: what GetRandomPassword can make.
- `src/features/secretsmanager/generate-password.tsx`: Generate password (GetRandomPassword)
  for the whole text value or any one field.
- `src/features/secretsmanager/kms-key-field.tsx`: the KMS key from the instance's enabled
  symmetric keys (through `api/kms`), or the default.
- `src/features/secretsmanager/edit-value-dialog.tsx`: Edit value, started from the current
  value (replaces `new-value-dialog.tsx`, removed).
- `src/features/secretsmanager/edit-details-dialog.tsx`: description and KMS key
  (UpdateSecret, no new version).
- `src/features/secretsmanager/secret-tags.tsx`: tags edited in place (UntagResource, then
  TagResource), with S3's `PairsEditor` and `pairsProblem`, imported from `features/s3/`.
- `src/features/secretsmanager/secret-versions.tsx`: each version's value on request, Make
  current (confirms, naming the version it replaces), add a label (moved from the version that
  has it), remove one (the last label confirms, since it deprecates the version).
- `src/features/secretsmanager/secret-rotation.tsx`: status, function (linked to the Lambda
  console), schedule, last and next rotation; Rotate now; Edit rotation (a function from the
  instance's Lambda functions, days or a `rate()`/`cron()` expression, a window, rotate
  immediately); Turn off (confirms).
- `src/features/secretsmanager/resource-policy.tsx`: the resource policy, read-only, formatted.
- `src/features/secretsmanager/restore-secret-button.tsx`, `value-view.tsx` (a revealed value,
  with a copy button per field and per field's reference).
- `test/secretsmanager-changes.test.ts`, `test/secretsmanager-console.test.ts`.

Files changed:

- `src/api/secretsmanager/client.ts`, `map.ts`, `queries.ts`: list entries carry the KMS key,
  tags, owning service and rotation; details carry the rotation; a value keeps a binary value's
  base64; new calls UpdateSecret, TagResource, UntagResource, UpdateSecretVersionStage,
  GetRandomPassword, RotateSecret, CancelRotateSecret, GetResourcePolicy, GetSecretValue by
  version; the secret and its versions poll every 2 seconds while rotation runs, for a minute
  at most.
- `src/features/secretsmanager/secrets-page.tsx`: search, the scheduled switch, columns for
  tags, managed by and rotation, checkboxes with "Delete N picked", Restore on scheduled rows.
- `src/features/secretsmanager/secret-page.tsx`: the name (not the ARN) in the heading and
  breadcrumb, then Value (Reveal, Edit value), References, Details (Edit details), Tags,
  Versions, Rotation, Resource policy; calls by the name once read.
- `src/features/secretsmanager/create-secret-dialog.tsx`, `secret-value-field.tsx`,
  `delete-secret-button.tsx`: tags, the KMS key picked, Generate password, Database
  credentials; one deletion or several, the recovery window first.
- `test/secretsmanager-map.test.ts`: the new members.

Shared files, left to the parent session (the exact edits are in
`/tmp/secretsmanager/shared-edits.md`): `src/frontend/src/router.tsx` (the Secrets route's
`validateSearch` and `SecretsSearch`), `src/desktop/test/smoke.mjs` (the step below), and,
optionally, `features/cloudformation/resource-pages.ts` (a stack's secret opens its page).
`features/service-views.ts` needs no change.

Smoke step (`11-secret`, `11-secrets`): create `smoke/secret` with two fields, one a generated
32-character password, a description and a tag; reveal it; copy one field and its reference and
read the clipboard back; Edit value, which starts from the current value, changes one field;
Make current on the earlier version brings the old value back; Delete schedules it (the
default), Restore brings it back; on the list, a search that matches nothing and one that
matches, pick it, Delete now.

Checks: none ran in this session (no node_modules, and the Nix dev shell can't download the
emulator). To run on Andrew's machine: just verify, just test-smoke 9483 and its screenshots,
just check, and the probe in the Research section. The only thing run here was plain
`node --test` on the UI's unit tests (which import nothing outside the repo): 445 passed, 0
failed, the 35 Secrets Manager tests among them. Nothing was type-checked or formatted by Biome,
so `just verify` may still ask for formatting or catch a type error.

Left for the next iteration:

- ~~Run the probe, then check against it: whether list entries carry tags, owning service and
  rotation (if not, drop those columns rather than describe each secret); whether `AWSPREVIOUS`
  follows a new value and Make current; what rotation does without a real rotation function;
  what GetResourcePolicy answers for a secret with no policy; and whether DescribeSecret reports
  the default key's alias.~~ Done in iteration 2.
- Rotate now after the minute's wait has run out doesn't start polling again until the page
  reloads.
- Several secrets at once from pasted JSON or `.env` lines; Paste in the key/value editor.
- Saving a binary value to a file (needs a save dialog in the main process).
- ~~Move S3's `PairsEditor` and `pairsProblem` (used here and by SSM) to `components/`.~~ Done
  in iteration 2.
- ~~The CloudFormation link from a stack's `AWS::SecretsManager::Secret`, if not applied now.~~
  Done (`features/cloudformation/resource-pages.ts`).

## Iterations

- 2026-12-19: ran the probe; every open question came back as the console assumed; PairsEditor comes from components/. Claude's call (review delegated).
