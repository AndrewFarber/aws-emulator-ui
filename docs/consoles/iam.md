# IAM console (`iam`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Security, Identity, & Compliance · Custom console: Users
(`/iam/users`) and a user (`/iam/users/$user`), Roles (`/iam/roles`) and a role
(`/iam/roles/$role`), Policies (`/iam/policies`) and a policy (`/iam/policies/$policy`)

## Research

### Model

210 operations, 176 implemented, on the awsQuery protocol (API 2010-05-08). The model binds no
model resources; the digest groups the operations by noun. The nouns that matter for a console:

- User: `CreateUser`, `GetUser`, `ListUsers`, `UpdateUser` (rename or move), `DeleteUser`,
  `TagUser`/`UntagUser`/`ListUserTags`, and `Put`/`DeleteUserPermissionsBoundary`
- AccessKey: `CreateAccessKey`, `ListAccessKeys`, `UpdateAccessKey` (Active or Inactive),
  `DeleteAccessKey`, `GetAccessKeyLastUsed`
- Role: `CreateRole`, `GetRole`, `ListRoles`, `UpdateRole` (description, maximum session),
  `UpdateAssumeRolePolicy` (the trust policy), `DeleteRole`, tags, and
  `Put`/`DeleteRolePermissionsBoundary`
- Policy and PolicyVersion: `CreatePolicy`, `GetPolicy`, `ListPolicies`, `DeletePolicy`, tags;
  `CreatePolicyVersion`, `GetPolicyVersion`, `ListPolicyVersions`, `SetDefaultPolicyVersion`,
  `DeletePolicyVersion`; `ListEntitiesForPolicy` (who it's attached to)
- Attachments and inline policies, the same seven operations for users, roles and groups:
  `Attach`/`Detach<X>Policy`, `ListAttached<X>Policies`, `Put`/`Get`/`Delete<X>Policy`,
  `List<X>Policies`
- Group: `CreateGroup`, `GetGroup` (its users), `ListGroups`, `UpdateGroup`, `DeleteGroup`,
  `AddUserToGroup`, `RemoveUserFromGroup`, `ListGroupsForUser`
- InstanceProfile: create, get, list, delete, `AddRoleToInstanceProfile`,
  `RemoveRoleFromInstanceProfile`, `ListInstanceProfilesForRole`
- Simulation: `SimulatePrincipalPolicy`, `SimulateCustomPolicy`,
  `GetContextKeysForPrincipalPolicy`, `GetContextKeysForCustomPolicy`
- The whole account at once: `GetAccountAuthorizationDetails` (every user, group, role and
  policy with their relationships, paginated), `GetAccountSummary` (counts and quotas)
- Identity providers: `OpenIDConnectProvider` (create, get, list, delete, client IDs,
  thumbprints) and `SAMLProvider`

Also implemented, rarely wanted locally: login profiles and `ChangePassword`, MFA devices, SSH
public keys, signing and server certificates, service-specific credentials, the account's
password policy and alias, credential reports, service last accessed reports, Organizations
reports, delegation requests, outbound web identity federation, `GetHumanReadableSummary`,
`AcquireRole` and `GetRoleTemplateVersion`, and `SetSecurityTokenServicePreferences`.

Not implemented (34): every WorkloadIdentityProvider and WorkloadIdentityTemplate operation
(27, new features), `UpdateOpenIDConnectProvider` (thumbprint updates go through
`UpdateOpenIDConnectProviderThumbprint`, which is implemented), and the six Organizations
operations for "organization-level resources", root credentials management and root sessions.
None is one a console needs.

Resource types: `AWS::IAM::Role`, `AWS::IAM::Policy`, `AWS::IAM::ManagedPolicy`,
`AWS::IAM::User`, `AWS::IAM::AccessKey`, `AWS::IAM::InstanceProfile`, `AWS::IAM::RolePolicy`,
`AWS::IAM::UserPolicy` and `AWS::IAM::GroupPolicy` are created. Not created:
`AWS::IAM::Group`, `AWS::IAM::UserToGroupAddition`, `AWS::IAM::OIDCProvider`,
`AWS::IAM::SAMLProvider`, `AWS::IAM::ServerCertificate`, `AWS::IAM::ServiceLinkedRole` and
`AWS::IAM::VirtualMFADevice`. So a stack with a CDK `iam.Group`, or a group policy's group,
deploys without its group, and a person makes it by hand; `AWS::IAM::GroupPolicy` is created,
but it names a group that may not exist.

### Console before iteration 2

Six pages, from `src/frontend/src/features/iam/` and `src/frontend/src/api/iam/`; the left
panel lists Users, Roles and Policies under the label "IAM" (`ShieldIcon`). Every list reads
all pages (`Marker`).

- **Users** (`/iam/users`): every user (`ListUsers`), with name, path, ARN, created, and a
  delete button. **Create user**: a name and an optional path.
- **A user** (`/iam/users/$user`): name and ARN; details (name, ID, path, created); **Access
  keys** (ID, status, created; create, which shows the ID and secret once in a dialog;
  activate or deactivate; delete); **Managed policies** (attach from a searchable picker of
  this account's and AWS's, detach); **Inline policies** (names; add, edit in a dialog,
  delete); **Groups** (names only, read-only); the **Policy simulator**.
- **Roles** (`/iam/roles`): name with a "Service-linked" badge, description, path, created,
  delete. **Create role**: a name, a description and a trust policy, with presets for three
  services (`lambda`, `ecs-tasks`, `events`) or this account.
- **A role** (`/iam/roles/$role`): name, ARN, badge; details (name, description, ID, path,
  maximum session, created); **Trust policy** (shown and edited); managed and inline policies
  as for a user; the policy simulator.
- **Policies** (`/iam/policies`): this account's managed policies, with a switch to include
  AWS's; columns policy, default version, attachments, updated. **Create policy**: a name, a
  description and a JSON document (a starter allowing `s3:GetObject`).
- **A policy** (`/iam/policies/$policy`): details; the default version's document; **Versions**
  (read, add, make default, delete); **Attached to** (users and roles open their pages; groups
  are plain text).
- **Deleting** a user, role or policy offers to remove what AWS refuses to delete around
  (`DeleteWithCleanupButton`): a user's keys, policies and groups; a role's policies and
  instance profiles; a policy's attachments and older versions.
- **Policy simulator** (on a user's or role's page): actions typed comma-separated, one
  ARN (`*` by default), then `SimulatePrincipalPolicy`; each result shows the action, the
  ARN, the decision (allowed, denied by a statement, nothing allows it) and the IDs
  of the policies that matched.
- **Smoke test:** creates `smoke-policy`, then `smoke-user` with an access key and the policy,
  simulates, then creates `smoke-role` trusting this account (STS's step assumes it).

What's missing or awkward, against the use cases below:

1. **Finding what a stack made is slow.** A CDK stack names roles like
   `MyStack-HandlerServiceRoleFCDC14AE-1A2B3C4D5E6F`, and a few stacks make dozens. The lists
   have no filter, no sort, and nothing that groups a stack's roles or shows the service that
   trusts each role (a "trusted entities" column).
2. **What a role may do is spread across dialogs.** The CDK puts every grant
   (`table.grantReadData(fn)`) into an inline policy named `…DefaultPolicy…`, and attaches AWS
   managed policies such as `AWSLambdaBasicExecutionRole`. The role's page lists them by name:
   reading an inline policy means opening its Edit dialog, and reading a managed one means
   leaving for its page. Nothing shows every statement the role has in one place.
3. **The simulator answers less than people ask.** One ARN only; no condition context
   keys (`GetContextKeysForPrincipalPolicy` would list them); no "simulate this document" mode
   (`SimulateCustomPolicy`) for a policy being written; matched statements show only a policy
   ID, not the statement. Whether the emulator enforces policies at all is unknown until the
   probe runs, and the page doesn't say.
4. **Credentials made here can't be used as they're copied.** The new access key dialog shows
   the ID and secret, but no `export` lines with the instance's endpoint and CA, and no
   `~/.aws/credentials` profile; STS's notes record the same gap. No last used
   (`GetAccessKeyLastUsed`), and the users list doesn't show who has keys.
5. **Groups have no page.** A user's groups are read-only names; a group can't be created,
   opened, filled or given policies, and a policy's "Attached to" lists groups as plain text.
   Since the release doesn't create `AWS::IAM::Group`, groups are made by hand or not at all.
6. **Settings a stack sets aren't shown or editable.** No tags anywhere (users, roles,
   policies); no permissions boundary; no `RoleLastUsed`; a role's description and maximum
   session can't be changed (`UpdateRole`); a user can't be renamed (`UpdateUser`); instance
   profiles appear only in the delete cleanup.
7. **Trust presets are narrow.** Three services and "this account"; no other service, no
   specific user or role, no web identity (OIDC) principal, and no OIDC providers to pick from.
8. **Resetting is one row at a time.** No picking several users, roles or policies (say, every
   name starting `test-`) and deleting them with their dependencies.
9. **Opening a policy by name lists every policy first** (`findPolicy` reads this account's,
   then AWS's, over a thousand on AWS), then calls `GetPolicy`. An ARN in the route would make
   it one call.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's code examples library, and what the CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| CreateUser | 8,352 (inflated: Cognito, Transfer, MQ, Identity Store share the name) | |
| ListUsers | 1,984 (inflated: Cognito's `ListUsersCommand`) | |
| CreateRole | 1,586 | 51,392 (inflated by unrelated `create_role`) |
| AddUserToGroup | 1,252 (Cognito has none; may be inflated by Identity Store) | |
| CreateGroup | 1,048 (inflated: Cognito, Resource Groups) | |
| GetRole | 802 | |
| PutRolePolicy | 688 | |
| DeleteRole | 579 | |
| CreatePolicy | 565 | |
| ListPolicies | 408 | |
| AttachRolePolicy | 404 | 8,800 |
| ListRoles | 364 | |
| ListAttachedRolePolicies | 309 | |
| CreateAccessKey | 294 | 3,464 |
| ListAccessKeys | 289 | |
| GetPolicyVersion | 260 | |
| ListRolePolicies | 222 | |
| SimulatePrincipalPolicy | 164 | |
| CreateInstanceProfile | 152 | |
| UpdateAssumeRolePolicy | 146 | |
| TagRole | 119 | |

Counts are GitHub's estimates, with forks, vendored code and tests. Several IAM names are
shared with other services, as marked, and most IAM is written in CloudFormation or the CDK
rather than in SDK calls, so these numbers undercount what people deploy.

- **AWS's basics scenario** ("Learn the basics",
  [code library](https://docs.aws.amazon.com/code-library/latest/ug/iam_example_iam_Scenario_CreateUserAssumeRole_section.html)):
  CreateUser, CreateAccessKey, S3 ListBuckets as the user (expected to fail), CreateRole
  trusting the user, CreatePolicy, AttachRolePolicy, PutUserPolicy (allow `sts:AssumeRole`),
  STS AssumeRole, ListBuckets with the session (expected to succeed), then DetachRolePolicy,
  DeletePolicy, DeleteRole, DeleteUserPolicy, DeleteAccessKey, DeleteUser. Other scenarios in
  the [library](https://docs.aws.amazon.com/code-library/latest/ug/iam_code_examples.html):
  manage access keys, policies, roles, the account, and "roll back a policy version".
- **The CDK** ([aws_iam](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_iam-readme.html)):
  `Role` makes `AWS::IAM::Role`; `addToPolicy` and every grant add statements to one inline
  `AWS::IAM::Policy` per principal (the `DefaultPolicy`; its name is general knowledge,
  unverified on that page); `ManagedPolicy`, `Policy`, `User` and `Group` map to their types
  (general knowledge); permissions boundaries set the role's or user's `PermissionsBoundary`;
  `OpenIdConnectProvider` is a custom resource, `OidcProviderNative` the native type (which
  this release doesn't create). Every `lambda.Function` gets a service role with
  `AWSLambdaBasicExecutionRole` (general knowledge), so roles far outnumber users in a stack.

Tiers:

- **Core:** ListRoles, GetRole, CreateRole, DeleteRole, UpdateAssumeRolePolicy;
  ListRolePolicies, GetRolePolicy, PutRolePolicy, DeleteRolePolicy;
  ListAttachedRolePolicies, AttachRolePolicy, DetachRolePolicy; ListPolicies, GetPolicy,
  GetPolicyVersion, CreatePolicy, DeletePolicy; ListUsers, GetUser, CreateUser, DeleteUser;
  CreateAccessKey, ListAccessKeys, DeleteAccessKey. Roles and their policies are what stacks
  make; users and keys are the basics scenario's and a local test's.
- **Common:** SimulatePrincipalPolicy (and SimulateCustomPolicy, GetContextKeysFor…);
  ListEntitiesForPolicy; policy versions; user inline policies and attachments; groups
  (CreateGroup, AddUserToGroup, GetGroup, group policies); tags (TagRole and friends);
  UpdateRole; UpdateAccessKey and GetAccessKeyLastUsed; instance profiles (EC2 roles); the
  permissions boundary; GetAccountAuthorizationDetails, which reads all of the above at once.
- **Rare or production-only:** passwords and login profiles, MFA, SSH keys, signing and server
  certificates, service-specific credentials, the account's password policy and alias,
  credential and last accessed reports (they need real traffic history), Organizations,
  delegation requests, outbound web identity federation, SAML providers, service-linked roles
  (`AWS::IAM::ServiceLinkedRole` isn't created). OIDC providers sit between common and rare:
  people test GitHub Actions or EKS trust with them, but `AWS::IAM::OIDCProvider` isn't created.

### Use cases

For a person running the emulator locally, most frequent first:

1. Check what a stack created: find a function's role among many generated names, read who
   may assume it, and read every statement it has (the grants' inline policy and the AWS
   managed ones) in one place, to confirm a grant landed.
2. Find out why a call is denied, or would be: ask whether a role or user may do an action on
   a specific ARN, see which statement decided it, and fix the policy where it lives.
3. Make credentials for local code or tests: a user with a policy and an access key, copied
   as `export` lines or a profile that already point at the instance.
4. Change permissions to reproduce a bug or test least privilege: edit an inline policy,
   attach or detach a managed one, edit a trust policy, roll a managed policy back to an older
   version, then run the flow again.
5. Make what a stack or another service expects but the release doesn't create: a group with
   its users and policies, an OIDC provider, a role to pass to `lambda:CreateFunction` or an
   instance profile for EC2.
6. Reset: delete what tests left behind (users, roles and policies with a prefix), each with
   its keys, attachments, inline policies, groups and instance profiles.
7. See who uses a managed policy before changing or deleting it.
8. Read the account at a glance: counts of users, roles, policies and groups, and the account
   ID the instance runs as.

### How AWS presents it

Researched 2026-12-18 from the IAM user guide. The web search budget was used up early, so
pages were fetched by known address only; items marked (unverified) come from general
knowledge of the console, not from a page read.

- **Navigation:** a dashboard, then User groups, Users, Roles, Policies, Identity providers and
  account settings, with Access Analyzer below (unverified as a list).
- **Users list:** an **Access key ID** column showing state and ID (`Active - AKIA…`, or `-`),
  and an **Access key last used** column turned on under Preferences. Other columns (groups,
  last activity, MFA, password age) unverified.
  [access-keys-admin-managed](https://docs.aws.amazon.com/IAM/latest/UserGuide/access-keys-admin-managed.html)
- **A user's page:** a Summary (access key IDs, status, last used), tabs Permissions, Groups,
  Tags, **Security credentials** (access keys, with an Actions menu to deactivate or delete)
  and **Last Accessed**. Creating a key first asks for a use case ("Other" to go on), then an
  optional description tag, then a **Retrieve access key** page with Show and **Download .csv
  file**; deleting one asks the person to type the key's ID.
  [access-keys-admin-managed](https://docs.aws.amazon.com/IAM/latest/UserGuide/access-keys-admin-managed.html),
  [id_users_list](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_users_list.html)
- **Create role:** three steps. **Trusted entity type** (AWS service, then a **Service or use
  case** that brings its trust policy), **Permissions policies** with an optional permissions
  boundary, then **Role name**, description and tags, reviewed before **Create role**.
  [id_roles_create_for-service](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_create_for-service.html)
- **A role's page:** Permissions, Trust relationships, Tags, Last Accessed and Revoke sessions
  (unverified as tabs; the user guide's overview links to "update a role trust policy",
  "update settings", "update permissions" and "revoke temporary credentials").
  [roles-managingrole-editing-console](https://docs.aws.amazon.com/IAM/latest/UserGuide/roles-managingrole-editing-console.html)
- **Create policy:** a **Policy editor** with **Visual** and **JSON** modes. The visual editor
  builds one block per service: actions by access level (List, Read, Write…), the Resource element
  by ARN or "any in this account", request conditions. The JSON editor checks syntax and adds
  IAM Access Analyzer's findings; **Import policy** copies statements from a managed policy;
  **Generate CloudFormation template** exports it.
  [access_policies_create-console](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_create-console.html)
- **Policy summary:** a policy reads as a table by service (**Service**, **Access level**
  Full or Limited per level, **Resource**, **Request condition**) under Explicit deny, Allow
  and Uncategorized services, with warnings such as "One or more actions do not have an
  applicable resource".
  [access_policies_understand-policy-summary](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_understand-policy-summary.html)
- **Last Accessed** tab on a user, group, role or policy: each service with when it was last
  used ("n days ago" or "Not accessed in the tracking period").
  [access_policies_last-accessed-view-data](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_last-accessed-view-data.html)
- **Policy simulator** (a separate console): **Principal mode** tests one user, group or role,
  with its policies all or one at a time, and lets the person add policies or a permissions
  boundary as if attached; **Custom mode** tests pasted policies. Context keys the policies
  use get values; results are allowed or denied per action and ARN, naming the policy
  and the statement that decided it.
  [access_policies_testing-policies](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_testing-policies.html)
- **Groups:** list, attach a policy, rename; membership is described but not as console steps
  on the page read.
  [id_groups_manage](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_groups_manage.html)

### How others present it

- **Google Cloud's Policy Troubleshooter:** asks for a principal, a Google Cloud
  resource name and one permission (or an error's ID, which fills them in), and answers with
  an **Access state**, then each policy kind (principal access boundary, deny, allow) with an **Access** column
  per binding and **See binding details**; relevance marks which bindings mattered. Worth
  taking: start from the denied call, and show why per policy and statement.
  [troubleshoot-access](https://docs.cloud.google.com/policy-intelligence/docs/troubleshoot-access)
- **Google Cloud, a service account's page:** a **Principals with access** tab (who may act as
  it, inherited grants included) and **Grant access** with a role picker searchable by name,
  product or permission. Worth taking: "who may assume this role" as a list of principals,
  not only as JSON.
  [manage-access-service-accounts](https://docs.cloud.google.com/iam/docs/manage-access-service-accounts)
- **Azure portal, Access control (IAM):** **Check access** picks a user, group or service
  principal and lists its assignments at that scope, inherited ones marked; **Role
  assignments** marks each as "This resource" or "(Inherited)".
  [check-access](https://learn.microsoft.com/azure/role-based-access-control/check-access),
  [role-assignments-list-portal](https://learn.microsoft.com/azure/role-based-access-control/role-assignments-list-portal)
  Worth taking: one list of a principal's effective grants, each saying where it comes from.
- **LocalStack:** its resource browser creates, views, edits and deletes users, groups, roles
  and policies ("Remove Selected" for several). Its **IAM Policy Stream** shows each API call
  as it happens with the policy it needs, and a **Summary Policy** merging them, with Enable
  and reset. Also policy enforcement, "Explainable IAM" logs of failed evaluations, and a
  simulator.
  [iam](https://docs.localstack.cloud/aws/services/iam/),
  [iam-policy-stream](https://docs.localstack.cloud/aws/capabilities/security-testing/iam-policy-stream/)
  Worth taking: build a least-privilege policy from the calls a flow made.
- **iamlive (command line):** records the calls an SDK or the CLI makes and prints a policy
  that allows exactly them, updated after each call. Same idea as LocalStack's stream.
  [iamlive](https://github.com/iann0036/iamlive)

Not confirmed from docs: the AWS console's list columns beyond access keys, a role page's tab
names, and LocalStack's IAM detail pages.

Ideas ranked for a person running the emulator locally:

1. **Effective permissions on a role's or user's page:** every statement from its inline
   policies, attached managed policies and groups, in one list (or AWS's per-service summary),
   each saying which policy it comes from, with the trust policy as a list of principals
   (Azure, Google Cloud, AWS's policy summary). This answers use case 1 without dialogs.
2. **A fuller simulator:** several ARNs, context keys listed from
   `GetContextKeysForPrincipalPolicy`, a custom mode for a document being written, and the
   matched statement shown and highlighted in its policy (AWS's simulator, Google Cloud's
   troubleshooter). Say plainly whether the emulator enforces policies (after the probe).
3. **Filter and group the lists:** a name filter, sorting, a "trusted entities" column, and
   a "made by a stack" hint where the name or tags show it (AWS's columns, unverified; new).
4. **Credentials ready to use:** the new key as `export` lines with the instance's endpoint
   and CA, and as a profile block, beside the plain ID and secret (ECR's push commands do it
   already; AWS offers a `.csv`).
5. **Groups as a page:** create, add and remove users, attach and inline policies (AWS,
   LocalStack); the release doesn't create stack groups, so this is how they get made.
6. **Pick several and delete with dependencies** (LocalStack's "Remove Selected"), for
   resetting after tests.
7. **Edit what's missing:** tags, permissions boundary, description and maximum session,
   rename; show `RoleLastUsed` and access key last used.
8. **Wider trust presets:** any service from a list, a user or role picked by name, and an
   OIDC provider (`sts:AssumeRoleWithWebIdentity`), with OIDC providers creatable.
9. **Later, if the emulator records calls:** a "policy from what this flow called" helper,
   from CloudTrail's event history (LocalStack's stream, iamlive).

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **The emulator enforces identity policies.** A new user's key with no policy is refused
  (`AccessDenied` on ListBuckets); attaching a policy allows the call; an Inactive key is
  `InvalidClientTokenId`. GetAccessKeyLastUsed fills date, service and region at once.
- **409 AWS managed policies** ship, AWSLambdaBasicExecutionRole among them, so the CDK's roles
  attach as on AWS.
- Validation as AWS: `MalformedPolicyDocument`, `EntityAlreadyExists` (names unique regardless
  of case), five policy versions at most (`LimitExceeded`), the default version can't be deleted
  (`DeleteConflict`), two access keys per user.
- Groups: inline and attached policies; a user's simulation counts its groups' policies.
- **SimulatePrincipalPolicy** gives allowed, explicitDeny and implicitDeny with the matched
  statements (`SourcePolicyId` such as `group_<group>_<policy>`, and positions);
  GetContextKeysForPrincipalPolicy lists `aws:RequestedRegion`; SimulateCustomPolicy works.
- GetRole has MaxSessionDuration, Tags and RoleLastUsed; ListRoles leaves Tags out, as AWS.
- Permissions boundaries, instance profiles, ListEntitiesForPolicy and
  GetAccountAuthorizationDetails work; the credential report stays `ReportInProgress`.

What the probe should look for, from the model and AWS's docs:

- **Enforcement**, the question that shapes the simulator's wording: whether a new user's
  key with no policy gets `AccessDenied` on `s3:ListBuckets`, gets through once a policy
  allows it, and gets `InvalidClientTokenId` once the key is inactive. If none of that is
  enforced, the console must say the simulator only evaluates documents.
- **AWS managed policies:** whether `ListPolicies --scope AWS` returns any, and whether
  `AWSLambdaBasicExecutionRole` and `AdministratorAccess` exist and attach. The CDK attaches
  them to every Lambda role, and the attach picker offers them today.
- **Documents:** whether `GetRole`, `GetRolePolicy` and `GetPolicyVersion` return documents
  URL-encoded (as AWS's query protocol does; the console's `readablePolicyDocument` decodes);
  whether a malformed document is refused (`MalformedPolicyDocument`).
- **Limits and conflicts:** a sixth policy version and a third access key refused
  (`LimitExceeded`); deleting the default version, an attached policy, a user with keys, a
  role with policies and a group with members refused (`DeleteConflict`); a name differing
  only in case refused (`EntityAlreadyExists`).
- **Fields:** `GetRole` with `MaxSessionDuration`, `Tags`, `RoleLastUsed` and
  `PermissionsBoundary`; `ListRoles` without tags; paths in ARNs; `GetAccessKeyLastUsed`
  filled after use; `AttachmentCount` after attaching.
- **Paging:** `ListUsers` with `MaxItems` returns a marker; `--path-prefix` filters.
- **Simulation:** `allowed`, `explicitDeny` and `implicitDeny`; `MatchedStatements` with
  `SourcePolicyId` and positions; a user's group policies counted; `ResourceArns` and context
  entries honoured; `SimulateCustomPolicy`; `GetContextKeysForPrincipalPolicy`.
- **The rest, once each:** `GetAccountAuthorizationDetails` (paging, filter), groups, instance
  profiles, permissions boundaries, tags, a login profile, an OIDC provider, a service-linked
  role, the credential report.

The probe script, to run before the plan and again on a new release:

```sh
#!/usr/bin/env bash
# Probes IAM on a throwaway emulator: the core and common operations in a
# realistic order (what a CDK stack makes, then what a person inspects and
# changes), then the rarer ones once each. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-iam.sh
# Needs aws and jq. Every call prints its output or its error; CHECK lines name
# what to compare against AWS's documentation.
set -uo pipefail

tmp="$(mktemp -d)"
user=probe-user
role=probe-role
group=probe-group
call() { aws "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
# Runs a command with the access key in $1 (a file of CreateAccessKey's
# output), and no profile's credentials.
as_user() {
  local key="$1"
  shift
  AWS_ACCESS_KEY_ID="$(jq -r .AccessKey.AccessKeyId "$key")" \
    AWS_SECRET_ACCESS_KEY="$(jq -r .AccessKey.SecretAccessKey "$key")" \
    AWS_SHARED_CREDENTIALS_FILE=/dev/null \
    aws "$@" --output json 2>&1
}

step "The caller: GetUser with no name, GetAccountSummary, ListAccountAliases"
call iam get-user
account="$(aws sts get-caller-identity --query Account --output text)"
call iam get-account-summary
call iam list-account-aliases
check "GetUser with no name answers the calling user (AWS: the key's user; root has no user)"
check "GetAccountSummary counts Users, Roles, Policies, Groups and quotas"

step "AWS managed policies: how many, and the ones the CDK attaches"
call iam list-policies --scope AWS --query 'length(Policies)'
call iam get-policy --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
call iam get-policy --policy-arn arn:aws:iam::aws:policy/AdministratorAccess
check "AWS has over 1,000; a Lambda's role from the CDK attaches AWSLambdaBasicExecutionRole"

step "CreatePolicy, then a bad document and a duplicate name"
doc='{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"s3:ListAllMyBuckets","Resource":"*"}]}'
call iam create-policy --policy-name probe-list-buckets --policy-document "$doc" \
  --description "probe" --tags Key=env,Value=dev
policy="arn:aws:iam::$account:policy/probe-list-buckets"
call iam create-policy --policy-name probe-bad --policy-document '{"Statement":"nope"}'
call iam create-policy --policy-name probe-list-buckets --policy-document "$doc"
check "AWS: MalformedPolicyDocument, then EntityAlreadyExists"

step "GetPolicy, ListPolicies (Local), GetPolicyVersion: is the document URL-encoded?"
call iam get-policy --policy-arn "$policy"
call iam list-policies --scope Local --query 'Policies[].[PolicyName,AttachmentCount,DefaultVersionId]'
call iam get-policy-version --policy-arn "$policy" --version-id v1
check "The query protocol returns Document URL-encoded; the CLI decodes it to JSON"

step "Policy versions: up to five, SetDefaultPolicyVersion, the sixth refused"
for i in 2 3 4 5; do
  call iam create-policy-version --policy-arn "$policy" --policy-document "$doc" \
    --query 'PolicyVersion.[VersionId,IsDefaultVersion]'
done
call iam create-policy-version --policy-arn "$policy" --policy-document "$doc"
check "AWS: LimitExceeded on the sixth version"
call iam set-default-policy-version --policy-arn "$policy" --version-id v3
call iam list-policy-versions --policy-arn "$policy" --query 'Versions[].[VersionId,IsDefaultVersion]'
call iam delete-policy-version --policy-arn "$policy" --version-id v3
check "AWS: DeleteConflict when deleting the default version"
call iam set-default-policy-version --policy-arn "$policy" --version-id v1
for i in 2 3 4 5; do call iam delete-policy-version --policy-arn "$policy" --version-id "v$i"; done

step "CreateUser with a path and tags, GetUser, ListUsers paging, TagUser, ListUserTags"
call iam create-user --user-name "$user" --path /probe/ --tags Key=team,Value=x
call iam get-user --user-name "$user"
call iam create-user --user-name PROBE-USER
check "AWS: EntityAlreadyExists (names are unique regardless of case)"
for i in 1 2 3; do call iam create-user --user-name "probe-extra-$i" --query User.UserName; done
call iam list-users --max-items 2 --query '{Users:Users[].UserName,NextToken:NextToken}'
call iam list-users --path-prefix /probe/ --query 'Users[].UserName'
call iam tag-user --user-name "$user" --tags Key=env,Value=dev
call iam list-user-tags --user-name "$user"
call iam untag-user --user-name "$user" --tag-keys env

step "Access keys: create two, a third refused, ListAccessKeys"
aws iam create-access-key --user-name "$user" --output json >"$tmp/key1.json" 2>&1
cat "$tmp/key1.json"
call iam create-access-key --user-name "$user" --query AccessKey.AccessKeyId
call iam create-access-key --user-name "$user"
check "AWS: LimitExceeded on a third key; key IDs start AKIA, secrets are 40 characters"
call iam list-access-keys --user-name "$user"

step "Enforcement: the new user's key, with no policy (AWS: AccessDenied)"
as_user "$tmp/key1.json" sts get-caller-identity
as_user "$tmp/key1.json" s3api list-buckets
check "If list-buckets succeeds, the emulator doesn't enforce identity policies; say so on the page"

step "GetAccessKeyLastUsed after the calls above"
call iam get-access-key-last-used --access-key-id "$(jq -r .AccessKey.AccessKeyId "$tmp/key1.json")"
check "AWS fills LastUsedDate, ServiceName and Region after use (with a delay)"

step "AttachUserPolicy, then the user's key again (AWS: allowed)"
call iam attach-user-policy --user-name "$user" --policy-arn "$policy"
call iam list-attached-user-policies --user-name "$user"
as_user "$tmp/key1.json" s3api list-buckets --query 'length(Buckets)'

step "UpdateAccessKey Inactive, then the key again (AWS: InvalidClientTokenId)"
call iam update-access-key --user-name "$user" --status Inactive \
  --access-key-id "$(jq -r .AccessKey.AccessKeyId "$tmp/key1.json")"
as_user "$tmp/key1.json" sts get-caller-identity
call iam list-access-keys --user-name "$user" --query 'AccessKeyMetadata[].[AccessKeyId,Status]'

step "Inline user policy: PutUserPolicy, ListUserPolicies, GetUserPolicy"
deny='{"Version":"2012-10-17","Statement":[{"Effect":"Deny","Action":"s3:DeleteBucket","Resource":"*"}]}'
call iam put-user-policy --user-name "$user" --policy-name no-delete --policy-document "$deny"
call iam list-user-policies --user-name "$user"
call iam get-user-policy --user-name "$user" --policy-name no-delete

step "Groups: CreateGroup, AddUserToGroup, GetGroup, ListGroupsForUser, AttachGroupPolicy"
call iam create-group --group-name "$group"
call iam add-user-to-group --group-name "$group" --user-name "$user"
call iam get-group --group-name "$group" --query '{Group:Group.GroupName,Users:Users[].UserName}'
call iam list-groups-for-user --user-name "$user" --query 'Groups[].GroupName'
call iam attach-group-policy --group-name "$group" --policy-arn "$policy"
call iam put-group-policy --group-name "$group" --policy-name g-inline --policy-document "$doc"
call iam list-attached-group-policies --group-name "$group"
call iam list-groups --query 'Groups[].GroupName'

step "Roles as the CDK makes them: a Lambda service role with an AWS managed policy"
trust='{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
call iam create-role --role-name "$role" --assume-role-policy-document "$trust" \
  --description "probe" --max-session-duration 7200 --tags Key=aws-cdk:path,Value=Probe/Fn/ServiceRole
call iam attach-role-policy --role-name "$role" \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
check "AWS attaches it; NoSuchEntity here means the release ships no AWS managed policies"

step "The CDK's grants: an inline DefaultPolicy (PutRolePolicy), then GetRole"
grant='{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["sqs:SendMessage","sqs:GetQueueUrl"],"Resource":"arn:aws:sqs:us-east-1:'"$account"':probe-queue"}]}'
call iam put-role-policy --role-name "$role" --policy-name ProbeFnServiceRoleDefaultPolicy --policy-document "$grant"
call iam get-role --role-name "$role"
check "GetRole: AssumeRolePolicyDocument (URL-encoded on the wire), MaxSessionDuration, Tags, RoleLastUsed"
call iam list-roles --query 'Roles[].[RoleName,Path,Description]'
check "ListRoles leaves out Tags and RoleLastUsed (AWS documents both as GetRole only)"
call iam list-role-policies --role-name "$role"
call iam get-role-policy --role-name "$role" --policy-name ProbeFnServiceRoleDefaultPolicy
call iam list-attached-role-policies --role-name "$role"

step "UpdateRole, UpdateAssumeRolePolicy, TagRole, ListRoleTags"
call iam update-role --role-name "$role" --description "probe, updated" --max-session-duration 3600
call iam update-assume-role-policy --role-name "$role" --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"AWS":"arn:aws:iam::'"$account"':root"},"Action":"sts:AssumeRole"}]}'
call iam update-assume-role-policy --role-name "$role" --policy-document '{"Statement":[]}'
check "AWS: MalformedPolicyDocument for an empty trust policy"
call iam tag-role --role-name "$role" --tags Key=env,Value=dev
call iam list-role-tags --role-name "$role"

step "Permissions boundary: PutRolePermissionsBoundary, then GetRole"
call iam put-role-permissions-boundary --role-name "$role" --permissions-boundary "$policy"
call iam get-role --role-name "$role" --query Role.PermissionsBoundary
call iam delete-role-permissions-boundary --role-name "$role"

step "Instance profiles: create, add the role, ListInstanceProfilesForRole"
call iam create-instance-profile --instance-profile-name probe-profile
call iam add-role-to-instance-profile --instance-profile-name probe-profile --role-name "$role"
call iam list-instance-profiles-for-role --role-name "$role" --query 'InstanceProfiles[].InstanceProfileName'

step "ListEntitiesForPolicy: the user, the group"
call iam list-entities-for-policy --policy-arn "$policy"
call iam get-policy --policy-arn "$policy" --query Policy.AttachmentCount

step "SimulatePrincipalPolicy: allowed, explicit deny, implicit deny; matched statements"
call iam simulate-principal-policy --policy-source-arn "arn:aws:iam::$account:user/probe/$user" \
  --action-names s3:ListAllMyBuckets s3:DeleteBucket sqs:SendMessage \
  --query 'EvaluationResults[].{a:EvalActionName,d:EvalDecision,m:MatchedStatements}'
check "AWS: allowed, explicitDeny, implicitDeny; MatchedStatements with SourcePolicyId and positions"
check "Group policies count: AWS includes the groups' policies for a user"
call iam simulate-principal-policy --policy-source-arn "arn:aws:iam::$account:role/$role" \
  --action-names sqs:SendMessage logs:PutLogEvents s3:GetObject \
  --resource-arns "arn:aws:sqs:us-east-1:$account:probe-queue" \
  --query 'EvaluationResults[].{a:EvalActionName,d:EvalDecision}'

step "SimulateCustomPolicy and GetContextKeysForPrincipalPolicy"
call iam simulate-custom-policy --policy-input-list "$doc" "$deny" \
  --action-names s3:ListAllMyBuckets s3:DeleteBucket \
  --query 'EvaluationResults[].{a:EvalActionName,d:EvalDecision}'
cond='{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"s3:GetObject","Resource":"*","Condition":{"StringEquals":{"aws:RequestedRegion":"us-east-1"}}}]}'
call iam put-role-policy --role-name "$role" --policy-name cond --policy-document "$cond"
call iam get-context-keys-for-principal-policy --policy-source-arn "arn:aws:iam::$account:role/$role"
call iam simulate-principal-policy --policy-source-arn "arn:aws:iam::$account:role/$role" \
  --action-names s3:GetObject \
  --context-entries ContextKeyName=aws:RequestedRegion,ContextKeyValues=eu-west-1,ContextKeyType=string \
  --query 'EvaluationResults[].{a:EvalActionName,d:EvalDecision}'
check "AWS: GetContextKeys lists aws:RequestedRegion; the simulation with eu-west-1 is implicitDeny"

step "GetAccountAuthorizationDetails: everything in one call, paged"
call iam get-account-authorization-details --max-items 2 \
  --query '{Users:length(UserDetailList),Roles:length(RoleDetailList),Groups:length(GroupDetailList),Policies:length(Policies),NextToken:NextToken}'
call iam get-account-authorization-details --filter Role \
  --query 'RoleDetailList[?RoleName==`'"$role"'`].{Inline:RolePolicyList[].PolicyName,Attached:AttachedManagedPolicies[].PolicyName,Profiles:InstanceProfileList[].InstanceProfileName}'

step "Rarer, once each: login profile, OIDC provider, service-linked role, credential report"
call iam create-login-profile --user-name "$user" --password 'Probe-Passw0rd!'
call iam get-login-profile --user-name "$user"
call iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1
call iam list-open-id-connect-providers
call iam create-service-linked-role --aws-service-name elasticbeanstalk.amazonaws.com
call iam list-roles --path-prefix /aws-service-role/ --query 'Roles[].RoleName'
call iam generate-credential-report
call iam get-credential-report --query '{State:ReportFormat,Generated:GeneratedTime}'
call iam generate-service-last-accessed-details --arn "arn:aws:iam::$account:role/$role"

step "Deletes refused while in use (AWS: DeleteConflict for each)"
call iam delete-policy --policy-arn "$policy"
call iam delete-user --user-name "$user"
call iam delete-role --role-name "$role"
call iam delete-group --group-name "$group"

step "Clean up in the order AWS needs, then confirm everything is gone"
call iam remove-role-from-instance-profile --instance-profile-name probe-profile --role-name "$role"
call iam delete-instance-profile --instance-profile-name probe-profile
for p in ProbeFnServiceRoleDefaultPolicy cond; do call iam delete-role-policy --role-name "$role" --policy-name "$p"; done
call iam detach-role-policy --role-name "$role" \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
call iam delete-role --role-name "$role"
call iam detach-group-policy --group-name "$group" --policy-arn "$policy"
call iam delete-group-policy --group-name "$group" --policy-name g-inline
call iam remove-user-from-group --group-name "$group" --user-name "$user"
call iam delete-group --group-name "$group"
call iam delete-login-profile --user-name "$user"
call iam detach-user-policy --user-name "$user" --policy-arn "$policy"
call iam delete-user-policy --user-name "$user" --policy-name no-delete
for k in $(aws iam list-access-keys --user-name "$user" --query 'AccessKeyMetadata[].AccessKeyId' --output text); do
  call iam delete-access-key --user-name "$user" --access-key-id "$k"
done
call iam delete-user --user-name "$user"
for i in 1 2 3; do call iam delete-user --user-name "probe-extra-$i"; done
call iam delete-policy --policy-arn "$policy"
call iam list-users --query 'Users[].UserName'
call iam list-roles --query 'Roles[].RoleName'
call iam list-policies --scope Local --query 'Policies[].PolicyName'
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** as now (users, roles, policies, versions, access keys, attach and inline, the
  simulator).
- **Common:** ListGroupPolicies, GetGroupPolicy, ListAttachedGroupPolicies and GetPolicy, read
  to list a principal's effective permissions.
- **Left out:** a Groups page (create, members, policies), tags and permissions boundaries,
  OIDC providers, the credential report (never ready in this release), a policy built from
  CloudTrail's history. Next iteration.

### Workflows

- See what a role or user may do: every statement from its inline and managed policies (and
  a user's groups'), denies first, each naming its policy, on the role's or user's page.
- Use a new access key at once: copy it as environment variables or as a profile pointed at
  this instance (its endpoint and CA), from the dialog that shows the secret once.
- Find a role or policy by name among the CDK's long names and AWS's 409 managed policies.

### Layouts

A. **The existing pages, extended (recommended).** An Effective permissions section on the role
   and user pages; the key dialog gains copy as environment variables and as a profile; Roles
   and Policies gain a name filter.

B. **An Access page per principal** (AWS's "Access Advisor" style tab set). More routes and
   tabs for what one section shows.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term; `@aws-sdk/client-iam`
was already a dev dependency. The secret stays in the dialog's state only, as before; the copy
buttons write it to the clipboard only when pressed.

## Build

Built 2026-12-19, layout A.

- `features/iam/permissions.ts`: statements flattened from documents (Action or NotAction,
  Resource or NotResource, Condition), denies first, each with its source.
  `effective-permissions.tsx` on the role and user pages; `iam.effectivePolicies` reads every
  policy, a user's groups' included.
- `access-keys.tsx`: the new key copied as environment variables or a profile, through STS's
  `credentials.ts` (the session token now optional) and `useCredentialsTarget`.
- `arns.ts`: `nameMatches`, the Roles and Policies filters.
- Tests: `test/iam-permissions.test.ts`, a no-token case in `test/sts-console.test.ts`. Smoke:
  the copy button in the key dialog; the starter policy's statement in Effective permissions.

Left for the next iteration: a Groups page; the simulator's matched statements highlighted and
context keys listed; tags, boundaries and descriptions; access key last used; OIDC providers.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
