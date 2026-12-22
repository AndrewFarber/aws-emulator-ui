# STS console (`sts`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Security, Identity, & Compliance · Custom console: Caller identity
(`/sts`): the instance's own identity, three tabs that call STS (Assume a role, Session token,
Lookups: access key info and decoding a message), then the sessions started while the app runs

## Research

### Model

15 operations, 12 implemented, on the awsQuery protocol (API 2011-06-15). The model binds no
model resources, and CloudFormation has no STS resource types, so nothing a stack deploys is an
STS model resource: STS holds no state a person lists. Every operation is a single call that
issues credentials or answers a question about them.

The nouns, as the digest groups them:

- Who am I: `GetCallerIdentity` (no input), `GetAccessKeyInfo` (an access key ID's account)
- Role sessions: `AssumeRole`, `AssumeRoleWithWebIdentity` (an OIDC token), `AssumeRoleWithSAML`
  (a SAML assertion), `AssumeRoot` (a member account's root, through Organizations)
- The caller's own sessions: `GetSessionToken` (with MFA optional), `GetFederationToken` (a
  federated user with a session policy), `GetScopedCredentials` (narrower credentials from a
  session)
- Tokens: `GetWebIdentityToken` (a JWT for outbound federation), `GetDelegatedAccessToken`
  (trades a token from another service for credentials)
- Errors: `DecodeAuthorizationMessage` (the decision behind an encoded denial)

Not implemented: `GetCertificate`, `GetTrustBundles` and `IssueWorkloadIdentityContext` (the
SPIFFE workload identity operations). None is one a console needs.

Inputs a console would set, beyond what the current page sends (from the model):

- `AssumeRole`: `RoleArn` and `RoleSessionName` required; `DurationSeconds`, `Policy`,
  `PolicyArns` (up to 10 managed policies as session policies), `Tags`, `TransitiveTagKeys`,
  `ExternalId`, `SourceIdentity`, `SerialNumber` and `TokenCode` (MFA), `ProvidedContexts`,
  `MinimumSessionTokenSize`. Its output adds `PackedPolicySize` and `SourceIdentity`.
- `AssumeRoleWithWebIdentity`: `RoleArn` and `WebIdentityToken` required; its output names the
  token's subject, provider and audience (`SubjectFromWebIdentityToken`, `Provider`,
  `Audience`), which is what a person checks when federation misbehaves.
- `GetFederationToken`: `Name` required; `Policy`, `PolicyArns`, `Tags`, `DurationSeconds`; its
  output has `FederatedUser`.
- `GetWebIdentityToken`: `Audience` and `SigningAlgorithm` required; returns a JWT and its
  expiry.

### Console before iteration 2

One page, Caller identity (`/sts`, files in `src/frontend/src/features/sts/` and
`src/frontend/src/api/sts/`; the smoke test assumes `smoke-role` and copies its credentials):

- **Caller identity:** the account, ARN and user ID the instance's calls are signed as
  (`GetCallerIdentity`), with a note that AWS Emulator UI calls with the instance's own long-term key.
- **Try it**, four tabs:
  - Assume a role: a role picker (IAM `ListRoles`, every role), a session name, a duration of
    900 to 3600 seconds and an optional session policy; shows the assumed-role ARN and the
    credentials.
  - Session token: `GetSessionToken` with a duration of 900 to 3600 seconds.
  - Access key info: `GetAccessKeyInfo` for a typed key ID.
  - Decode a message: `DecodeAuthorizationMessage`, formatted when it's JSON.
- Credentials stay in the component's state only (mutations with `gcTime: 0`, reset at once);
  the secret parts are hidden until revealed, forgotten when hidden, and copy as three `export`
  lines.

What's missing or awkward, against the use cases below:

1. **The credentials can't be used against the instance as they're copied.** The export lines
   set the keys and the session token, but not the endpoint or the CA, so a pasted shell calls
   real AWS. ECR's push commands already build such lines from the instance's endpoint and run
   folder (`features/ecr/push-commands.tsx`); this page doesn't. No `~/.aws/credentials`
   profile block either.
2. **Nothing can be done as the session inside AWS Emulator UI.** The person can't check "can this
   role do X" without leaving the app: every call AWS Emulator UI makes is signed with the instance's
   own key. A first check, GetCallerIdentity as the session, is missing too.
3. **The duration is capped at 3600 seconds** for both forms. A role's maximum can be 12 hours
   (IAM's role page already shows `MaxSessionDuration`), and `GetSessionToken` and
   `GetFederationToken` allow up to 36 hours for an IAM user.
4. **The role picker lists every role**, including service roles a CDK stack creates (Lambda,
   ECS), which only their service may assume. Picking one ends in `AccessDenied` with a hint.
   The picker doesn't say who each role trusts, and a role page in IAM can't start a session.
5. **AssumeRole's form lacks** `ExternalId` (CDK bootstrap template version 29 and third-party
   roles use it), managed session policies (`PolicyArns`), session tags and `SourceIdentity`.
6. **No web identity flow.** `AssumeRoleWithWebIdentity` is the second most used role call
   (Usage), and the one behind Cognito identity pools, EKS service accounts and GitHub OIDC.
7. **Sessions vanish on navigation**, by design. There is no list of the sessions started in
   this run, with their expiry, to come back to; the credentials themselves need not be kept
   to list them.
8. **The page's copy breaks the ontology**: "partial in this release" is a coverage word the
   ontology forbids, and its claims (key IDs starting with EMULATOR, tags and revocation not
   taking effect) aren't backed by a probe in these notes. The probe below checks them.
9. The tabs mix the two common tasks (assume a role, a session token) with two rare lookups,
   all on one page titled after the identity.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, the IAM user guide's comparison of STS
credentials, and what the CDK does.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| GetCallerIdentity | 2,748 | 49,088 |
| AssumeRole | 5,080 | 17,504 |
| GetSessionToken | 158 | 7,488 |
| AssumeRoleWithWebIdentity | 319 | 4,448 |
| AssumeRoleWithSAML | 131 | 712 |
| GetFederationToken | 154 | 580 |
| DecodeAuthorizationMessage | 127 | 452 |
| GetAccessKeyInfo | 129 | 68 |
| GetWebIdentityToken | 72 | |
| AssumeRoot | 27 | |

Counts are GitHub's estimates, with forks, vendored code and tests. The TypeScript counts near
130 are likely a floor set by vendored copies of `@aws-sdk/client-sts` itself, which defines
every command (unverified); the Python counts separate the operations better.
`GetCallerIdentity` in Python is inflated by its use as a "are my credentials valid" check in
scripts and tools, which is itself a use case here.

- **AWS's SDK code examples** (JavaScript v3): one action, `AssumeRole` (a session named
  `session1`, 900 seconds), and no scenario.
  [javascript_3_sts_code_examples](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_sts_code_examples.html).
  The `awsdocs/aws-doc-sdk-examples` repository itself couldn't be read from this session.
- **The IAM user guide's comparison** gives each call's caller and lifetime: the `AssumeRole`
  family lasts 15 minutes to the role's maximum, an hour by default; `GetSessionToken` and
  `GetFederationToken` last 15 minutes to 36 hours, 12 hours by default, for an IAM user, and at
  most an hour for the root user; session policies narrow `AssumeRole` and
  `GetFederationToken`, not `GetSessionToken`.
  [id_credentials_sts-comparison](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_sts-comparison.html)
- **The CDK:** no construct creates anything in STS. `iam.Role`'s `assumedBy` principals
  (`AccountPrincipal`, `ServicePrincipal`, `WebIdentityPrincipal`, `FederatedPrincipal`, the
  `withSessionTags()` and `withConditions()` variants) and `externalIds` decide who may call
  `AssumeRole` on a role; `grantAssumeRole` grants it to IAM identities.
  `OpenIdConnectProvider` is a custom resource (stripped on AWS Emulator UI's Deploy page);
  `OidcProviderNative` is the plain `AWS::IAM::OIDCProvider`.
  [aws_iam readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_iam-readme.html).
  Bootstrapping creates the deployment, file publishing, image publishing and lookup roles, which
  the CDK CLI assumes on every deployment; template version 29 rejects an `ExternalId` by default.
  [bootstrapping-env](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping-env.html).
  So an AWS Emulator UI deployment likely calls `AssumeRole` on the instance too (unverified here), and
  the bootstrap roles are the first assumable roles a person sees there.

Tiers:

- **Core:** `GetCallerIdentity`, `AssumeRole`. The top of both counts, the only SDK example, and
  what the CDK CLI does on every deployment.
- **Common:** `GetSessionToken` (7.5k in Python; MFA scripts), `AssumeRoleWithWebIdentity`
  (4.4k in Python; Cognito identity pools, EKS, CI OIDC), `DecodeAuthorizationMessage` (debugging
  a denial, cheap to keep).
- **Rare or production-only:** `GetFederationToken` and `AssumeRoleWithSAML` (custom federation
  brokers and corporate SSO; a SAML assertion is hard to make locally), `GetAccessKeyInfo` (68
  in Python), `GetWebIdentityToken`, `GetScopedCredentials` and `GetDelegatedAccessToken`
  (new, specialised), `AssumeRoot` (Organizations' member accounts, meaningless on one local
  account).

### Use cases

For a person running the emulator locally, most frequent first:

1. Check who the instance thinks they are: the account ID and ARN their code and the CDK see
   (for ARNs in tests, `CDK_DEFAULT_ACCOUNT`, trust policies).
2. Assume a role their stack created (a Lambda's or a task's role is service-only, but the CDK's
   bootstrap roles and their own cross-account or CI roles trust the account), to check that its
   trust policy lets them in and its session ARN is what their code expects.
3. Get credentials for that role session into a terminal or their app's config, pointed at the
   instance, to run their code as the role.
4. Check what a role session may do: call an operation as it and see allowed or `AccessDenied`,
   or decode an encoded denial (the IAM console's policy simulator covers the policy side).
5. Test web identity federation: assume a role with an OIDC token (Cognito, a CI provider, a
   hand-made JWT) and see the subject, audience and provider STS read from it.
6. Get a session token for the instance's own identity, with a duration, for code that expects
   temporary credentials (an `AWS_SESSION_TOKEN` set).
7. Look up which account an access key ID belongs to, or try a federation token with a session
   policy: rare, and reachable from the generic console.

Resetting state doesn't apply: STS keeps nothing a person deletes, and sessions end by expiry.

### How AWS presents it

AWS's console has no STS console. STS shows in two places, researched 2026-12-18:

- **Switch role** (the IAM user guide): the account menu at the top right shows
  `username@account`; Switch role asks for the account, the role (its full path and name), an
  optional display name and a display color. While a role is active the display name and color
  replace the user name in the navigation bar, "the main visual cue that your permissions have
  changed". The last several roles stay on the menu; Switch back restores the original
  identity. A console session lasts an hour by default, capped by the role's maximum and the
  user's own session; role chaining is limited to an hour. Up to five identities can be signed
  in at once. Roles that require an `ExternalId` can't be switched to in the console.
  [id_roles_use_switch-role-console](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_switch-role-console.html)
- **The IAM policy simulator**: pick a user, group or role, see its policies in a side panel
  (each can be excluded), add actions and resource ARNs, and read one row per action: allowed,
  implicitly denied or explicitly denied, with a short reason. A resource-based policy can be
  included for S3, SQS, SNS and Glacier.
  [policies_policy-simulator-how-to](https://docs.aws.amazon.com/IAM/latest/UserGuide/policies_policy-simulator-how-to.html).
  AWS Emulator UI's IAM console already has one (`features/iam/policy-simulator.tsx`).
- AWS's CloudShell runs as the console's identity, so `aws sts get-caller-identity` there shows
  the switched role (unverified, well known).

### How others present it

- **Google Cloud:** no console impersonation at all: "you can't impersonate a service account
  to access resources in the Google Cloud console". gcloud's `--impersonate-service-account`
  flag makes short-lived credentials before each command; the permission is
  `iam.serviceAccounts.getAccessToken`. Short-lived credentials last "a few hours or shorter"
  and don't renew. Worth taking: impersonation as a flag on any call, rather than a separate
  identity to switch to.
  [service-account-impersonation](https://docs.cloud.google.com/iam/docs/service-account-impersonation)
- **Azure portal, Check access:** on any scope's Access control (IAM) page, View my access, or
  Check access for a user, group or service principal: their role and deny assignments at this
  scope and inherited. It lists assignments rather than computing a decision. Worth taking: "who
  am I and what may I do here", on the page of the thing.
  [check-access](https://learn.microsoft.com/azure/role-based-access-control/check-access)
- **Granted (Common Fate's CLI):** `assume` with no argument opens a searchable role picker;
  credentials apply to that terminal only; it prints when they expire; `-d 3h` sets a lifetime
  within the role's maximum. `assume -c` opens the AWS console as the role, `-u` prints the URL,
  and `granted console` reads the three `AWS_*` variables from the environment. Worth taking:
  a searchable picker, the expiry printed with the credentials, and lifetimes in hours.
  [assuming-roles](https://docs.commonfate.io/granted/usage/assuming-roles),
  [console](https://docs.commonfate.io/granted/usage/console)
- **Leapp (desktop):** a list of sessions across accounts and kinds (IAM user, role, SSO),
  "automatic short-lived credentials rotation", consoles for several accounts at once.
  [noovolari/leapp](https://github.com/noovolari/leapp). Its session list, start and stop per
  session, and named profiles are known from the app (unverified; its docs weren't read).
- **LocalStack:** documents STS (8 of 11 operations it lists) with a CLI walkthrough: create a
  user and a key, `get-session-token`, a role trusting the account root, `assume-role`, then
  `get-caller-identity`. No STS page in its web UI is mentioned.
  [localstack sts](https://docs.localstack.cloud/aws/services/sts/)

Ideas ranked for a person running the emulator locally:

1. Credentials that work at once against this instance: export lines and a credentials-file
   profile that include the endpoint (`AWS_ENDPOINT_URL`) and the CA (`AWS_CA_BUNDLE`), as
   ECR's push commands do (new; none of the tools above has an emulator to point at).
2. Act as a role session inside AWS Emulator UI: GetCallerIdentity as it at once, then any operation
   as it, to see allowed or `AccessDenied` (AWS's Switch role, gcloud's per-call impersonation).
   A display of "calling as" in the page, like AWS's colored display name. This needs an engine
   method that signs with given credentials, and possibly a new term (a role session) for the
   ontology: ask first.
3. Say which roles the caller may assume: read each role's trust policy and mark service-only
   ones, with the reason, before the call fails (new; AWS's console only fails). Start a
   session from IAM's role page too.
4. Lifetimes up to what STS allows, in hours and minutes, defaulting to the role's
   `MaxSessionDuration` (Granted's `-d 3h`; AWS's limits from the comparison table).
5. A list of the sessions started in this run (role, session name, ARN, expiry counting down),
   without their secrets, with "get new credentials" on each (AWS's role history, Leapp's
   session list).
6. Web identity: paste or make an unsigned test JWT, assume a role with it, show the subject,
   audience and provider STS read, and decode the token's claims locally (new).
7. AssumeRole's missing inputs: external ID, managed session policies, session tags, source
   identity (the model; CDK bootstrap v29).
8. Move the rare lookups (access key info, decode a message, federation token) behind the
   catalog's operations, or a small "Tools" section, so the page leads with the two common tasks.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below; its `as_session` helper first set `AWS_PROFILE=''`,
which the CLI reads as a profile named "", so it was fixed to leave the variable unset). Results:

- **GetCallerIdentity:** `arn:aws:iam::000000000000:user/emulator`, a user ID starting `AIDA`. As a
  role session: the assumed-role ARN and `<role ID>:<session name>`, as AWS.
- **AssumeRole:** the ARN and `AssumedRoleId` as AWS; access key IDs start with `EMUL` (AWS: `ASIA`);
  an hour by default. The role's `MaxSessionDuration` is enforced (`ValidationError` over 7200 on a
  7200 role), and so is the one-hour limit on role chaining. The session name's pattern is
  checked. A malformed session policy fails with `MalformedPolicyDocument`. `SourceIdentity` is
  echoed; `PackedPolicySize` is a small number (1 to 4 here).
- **Trust is enforced:** `AccessDenied` for a service-only role, a missing role, and a role
  needing an `ExternalId` that wasn't given; success with it.
- **Permissions are enforced:** the session could `ListBuckets` (its role allows it) and got
  `AccessDenied` on `ListQueues` ("no identity-based policy allows"); a session policy narrowed it
  ("no session policy allows"). So a console can show real allowed and denied answers as a session.
- **DecodeAuthorizationMessage:** no denial carried an encoded message (SQS and S3 denials don't
  on AWS either); junk fails with `InvalidAuthorizationMessageException`.
- **GetSessionToken:** 12 hours by default, 900 to 129600 accepted, 129601 a `ValidationError`;
  refused with session credentials ("Cannot call GetSessionToken with session credentials"); as
  the caller's own identity. Keys start with `EMUL`.
- **GetFederationToken:** the federated user's ARN as AWS.
- **AssumeRoleWithWebIdentity** with an unsigned JWT: `InvalidIdentityToken`, "Couldn't retrieve
  verification key from your identity provider": the release fetches the issuer's keys, so a
  made-up issuer can't be used locally. **AssumeRoleWithSAML** with junk: `InvalidIdentityToken`.
- **GetWebIdentityToken:** `OutboundWebIdentityFederationDisabledException`, as AWS by default.
  **AssumeRoot:** `AccessDenied`. **GetDelegatedAccessToken:** `ValidationError`.
- `GetScopedCredentials` and `GetCertificate` aren't in the CLI (awscli 2.36.31): not tried.
- **A session outlives its role:** still valid after the role is deleted, as AWS.

What the probe should look for, from the model and AWS's docs:

- `GetCallerIdentity` with the instance's key: the account and ARN AWS Emulator UI shows today
  (`000000000000` in the smoke test); as a role session, the assumed-role ARN and the role ID
  with the session name.
- `AssumeRole`: the ARN's form, the key's prefix (`ASIA` on AWS; the current page claims
  `EMULATOR`), the expiry (an hour by default), whether the role's `MaxSessionDuration` and the
  one-hour chaining limit are enforced, the session name's pattern, `MalformedPolicyDocument`
  for a bad session policy, `PackedPolicySize`, `SourceIdentity` echoed back.
- Trust: whether `AccessDenied` comes for a service-only role, a missing role, and a role whose
  trust needs an `ExternalId` that wasn't given; and success when it was. This decides whether
  idea 3 can rely on the emulator or must read the trust policy itself.
- Enforcement: whether a role session's calls are refused when its policies don't allow them,
  and whether a session policy narrows them. If the emulator doesn't enforce policies, "act as
  a session" (idea 2) can show identity but not permissions, and the page must say so.
- `GetSessionToken`: the default (12 hours for an IAM user, an hour for root), 900 and 129600
  accepted, 129601 refused, refused with temporary credentials.
- `GetFederationToken`: the federated user's ARN and the root caller's one-hour cap.
- `AssumeRoleWithWebIdentity` with an unsigned JWT for a provider that exists: whether the
  emulator checks the signature, the issuer, the audience and the expiry, and what
  `SubjectFromWebIdentityToken`, `Provider` and `Audience` say. Local OIDC testing (idea 6)
  depends on it.
- `DecodeAuthorizationMessage` on a real encoded message (EC2 denials carry one on AWS; SQS's
  don't) and on junk (`InvalidAuthorizationMessageException`).
- `GetWebIdentityToken`, `GetScopedCredentials`, `AssumeRoot`, `GetDelegatedAccessToken`: an
  error or an answer, noted once.
- `GetCertificate`: the not-implemented error the catalog predicts.
- A session after its role is deleted: AWS keeps it valid until it expires.

The probe script, to run before the plan and again on a new release:

```sh
#!/usr/bin/env bash
# Probes STS on a throwaway emulator: the core and common operations in a
# realistic order, then the rarer ones once each. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-sts.sh
# Needs aws, jq and base64. Every call prints its output or its error; CHECK
# lines name what to compare against AWS's documentation.
set -uo pipefail

tmp="$(mktemp -d)"
role=probe-role
call() { aws "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
# Runs a command with the temporary credentials in $1 (a file of AssumeRole's
# or GetSessionToken's output), and no profile.
as_session() {
  local creds="$1"
  shift
  AWS_ACCESS_KEY_ID="$(jq -r .Credentials.AccessKeyId "$creds")" \
    AWS_SECRET_ACCESS_KEY="$(jq -r .Credentials.SecretAccessKey "$creds")" \
    AWS_SESSION_TOKEN="$(jq -r .Credentials.SessionToken "$creds")" \
    AWS_SHARED_CREDENTIALS_FILE=/dev/null \
    aws "$@" --output json 2>&1
}

step "GetCallerIdentity with the instance's own key"
call sts get-caller-identity
account="$(aws sts get-caller-identity --query Account --output text)"
own_key="$(aws configure get aws_access_key_id)"
check "Account is 12 digits; Arn is the account root or an IAM user; UserId is set"

step "GetAccessKeyInfo for the instance's key, and for a made-up key"
call sts get-access-key-info --access-key-id "$own_key"
call sts get-access-key-info --access-key-id AKIAIOSFODNN7EXAMPLE
check "AWS answers an account for any well-formed key ID, without checking it exists"

step "A role this account may assume, allowed only s3:ListAllMyBuckets"
trust="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\
\"Principal\":{\"AWS\":\"arn:aws:iam::$account:root\"},\"Action\":[\"sts:AssumeRole\",\"sts:TagSession\",\"sts:SetSourceIdentity\"]}]}"
call iam create-role --role-name "$role" --assume-role-policy-document "$trust" \
  --max-session-duration 7200 --query 'Role.[Arn,MaxSessionDuration]'
call iam put-role-policy --role-name "$role" --policy-name list-buckets --policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"s3:ListAllMyBuckets","Resource":"*"}]}'
role_arn="arn:aws:iam::$account:role/$role"

step "AssumeRole with the defaults"
aws sts assume-role --role-arn "$role_arn" --role-session-name probe --output json \
  >"$tmp/assumed.json" 2>&1
jq '{AssumedRoleUser, Expiration: .Credentials.Expiration,
  KeyPrefix: (.Credentials.AccessKeyId[0:4]), PackedPolicySize, SourceIdentity}' "$tmp/assumed.json"
check "AssumedRoleUser.Arn is arn:aws:sts::<account>:assumed-role/$role/probe"
check "AssumedRoleId is <role ID>:probe; the key starts with ASIA; expiry is one hour away"

step "GetCallerIdentity as the role session"
as_session "$tmp/assumed.json" sts get-caller-identity
check "Arn is the assumed-role ARN, UserId the AssumedRoleId"

step "GetAccessKeyInfo for the session's key"
call sts get-access-key-info --access-key-id "$(jq -r .Credentials.AccessKeyId "$tmp/assumed.json")"

step "The session's permissions: one allowed call, one the role doesn't allow"
as_session "$tmp/assumed.json" s3api list-buckets --query 'length(Buckets)'
as_session "$tmp/assumed.json" sqs list-queues | tee "$tmp/denied.txt"
check "AWS denies sqs:ListQueues with AccessDenied; if it succeeds, policies aren't enforced"

step "AssumeRole as the role session (role chaining), longer than an hour"
call sts assume-role --role-arn "$role_arn" --role-session-name direct --duration-seconds 7200 \
  --query Credentials.Expiration
as_session "$tmp/assumed.json" sts assume-role --role-arn "$role_arn" \
  --role-session-name chain --duration-seconds 7200
check "AWS refuses a chained session over 3600 seconds (ValidationError); 7200 from a user is fine"

step "AssumeRole with a duration over the role's maximum (7200)"
call sts assume-role --role-arn "$role_arn" --role-session-name too-long --duration-seconds 10800
check "AWS: ValidationError, DurationSeconds exceeds the MaxSessionDuration set for this role"

step "AssumeRole with a session name AWS refuses"
call sts assume-role --role-arn "$role_arn" --role-session-name 'has space'
check "AWS: ValidationError on RoleSessionName's pattern [\\w+=,.@-]*"

step "AssumeRole with a session policy that allows nothing the role allows"
aws sts assume-role --role-arn "$role_arn" --role-session-name narrowed --output json --policy \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"sqs:ListQueues","Resource":"*"}]}' \
  >"$tmp/narrowed.json" 2>&1
jq '{PackedPolicySize}' "$tmp/narrowed.json"
as_session "$tmp/narrowed.json" s3api list-buckets --query 'length(Buckets)'
check "AWS denies both calls: a session policy only narrows (the intersection is empty)"

step "AssumeRole with a malformed session policy"
call sts assume-role --role-arn "$role_arn" --role-session-name bad --policy '{"Statement":'
check "AWS: MalformedPolicyDocument"

step "AssumeRole with tags, transitive tag keys and a source identity"
call sts assume-role --role-arn "$role_arn" --role-session-name tagged \
  --tags Key=team,Value=probe Key=stage,Value=test --transitive-tag-keys team \
  --source-identity probe-person \
  --query '{Arn:AssumedRoleUser.Arn,PackedPolicySize:PackedPolicySize,SourceIdentity:SourceIdentity}'
check "SourceIdentity echoes probe-person; PackedPolicySize is a percentage"

step "A role that requires an external ID"
trust_ext="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\
\"Principal\":{\"AWS\":\"arn:aws:iam::$account:root\"},\"Action\":\"sts:AssumeRole\",\
\"Condition\":{\"StringEquals\":{\"sts:ExternalId\":\"SUPPLY-ME\"}}}]}"
call iam create-role --role-name probe-external --assume-role-policy-document "$trust_ext" \
  --query Role.Arn
call sts assume-role --role-arn "arn:aws:iam::$account:role/probe-external" \
  --role-session-name no-id --query AssumedRoleUser.Arn
call sts assume-role --role-arn "arn:aws:iam::$account:role/probe-external" \
  --role-session-name with-id --external-id SUPPLY-ME --query AssumedRoleUser.Arn
check "AWS: AccessDenied without the external ID, success with it"

step "A role only a service may assume"
call iam create-role --role-name probe-lambda --assume-role-policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  --query Role.Arn
call sts assume-role --role-arn "arn:aws:iam::$account:role/probe-lambda" \
  --role-session-name person
check "AWS: AccessDenied, since the trust policy names only lambda.amazonaws.com"

step "A role that doesn't exist"
call sts assume-role --role-arn "arn:aws:iam::$account:role/no-such-role" \
  --role-session-name probe
check "AWS: AccessDenied (not NoSuchEntity), naming the caller and the role"

step "DecodeAuthorizationMessage: on an encoded message from a denial, if any came, else junk"
encoded="$(grep -o 'Encoded authorization failure message: [^ ]*' "$tmp/denied.txt" |
  head -1 | sed 's/.*: //')"
call sts decode-authorization-message --encoded-message "${encoded:-not-a-real-message}"
check "AWS: a JSON document (allowed, explicitDeny, matchedStatements, context) for a real one; \
InvalidAuthorizationMessageException for junk"

step "GetSessionToken: default, 900 seconds, 36 hours, and too long"
aws sts get-session-token --output json >"$tmp/token.json" 2>&1
jq '{Expiration: .Credentials.Expiration, KeyPrefix: (.Credentials.AccessKeyId[0:4])}' \
  "$tmp/token.json"
call sts get-session-token --duration-seconds 900 --query Credentials.Expiration
call sts get-session-token --duration-seconds 129600 --query Credentials.Expiration
call sts get-session-token --duration-seconds 129601
check "AWS: default 12 hours for an IAM user (1 hour for root); 900 to 129600; ValidationError above"
as_session "$tmp/token.json" sts get-caller-identity
check "AWS: the same identity as the caller"

step "GetSessionToken as a role session"
as_session "$tmp/assumed.json" sts get-session-token
check "AWS refuses GetSessionToken with temporary credentials"

step "GetFederationToken with a policy"
call sts get-federation-token --name probe-fed --duration-seconds 3600 --policy \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"s3:ListAllMyBuckets","Resource":"*"}]}' \
  --query '{FederatedUser:FederatedUser,Expiration:Credentials.Expiration}'
check "FederatedUser.Arn is arn:aws:sts::<account>:federated-user/probe-fed; a root caller may get \
at most an hour"

step "AssumeRoleWithWebIdentity with a made-up, unsigned token"
call iam create-open-id-connect-provider --url https://issuer.example.com --client-id-list probe \
  --thumbprint-list 0000000000000000000000000000000000000000
call iam create-role --role-name probe-oidc --assume-role-policy-document \
  "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Federated\":\
\"arn:aws:iam::$account:oidc-provider/issuer.example.com\"},\"Action\":\"sts:AssumeRoleWithWebIdentity\"}]}" \
  --query Role.Arn
b64() { printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '='; }
now="$(date +%s)"
jwt="$(b64 '{"alg":"RS256","typ":"JWT"}').$(b64 "{\"iss\":\"https://issuer.example.com\",\
\"sub\":\"probe-user\",\"aud\":\"probe\",\"iat\":$now,\"exp\":$((now + 600))}").c2lnbmF0dXJl"
call sts assume-role-with-web-identity --role-arn "arn:aws:iam::$account:role/probe-oidc" \
  --role-session-name web --web-identity-token "$jwt" \
  --query '{Arn:AssumedRoleUser.Arn,Subject:SubjectFromWebIdentityToken,Provider:Provider,Audience:Audience}'
check "AWS rejects the bad signature (InvalidIdentityToken); note whether the emulator checks it, \
since local OIDC testing depends on it"

step "AssumeRoleWithSAML with a junk assertion"
call sts assume-role-with-saml --role-arn "$role_arn" \
  --principal-arn "arn:aws:iam::$account:saml-provider/none" --saml-assertion "$(b64 '<x/>')"
check "AWS: InvalidIdentityToken or a validation error"

step "GetWebIdentityToken (outbound federation)"
call sts get-web-identity-token --audience https://example.com --signing-algorithm RS256
check "AWS: OutboundWebIdentityFederationDisabledException until it's turned on; note what the \
emulator does, and decode the JWT's claims if it returns one"

step "GetScopedCredentials as the role session"
as_session "$tmp/assumed.json" sts get-scoped-credentials --duration-seconds 300
check "AWS: credentials no longer than the calling session; note SessionInfo"

step "AssumeRoot, GetDelegatedAccessToken (organization and trade-in flows)"
call sts assume-root --target-principal 111122223333 \
  --task-policy-arn arn=arn:aws:iam::aws:policy/root-task/IAMAuditRootUserCredentials
call sts get-delegated-access-token --trade-in-token not-a-real-token
check "Both need an organization or a token from another service; expect an error, and note which"

step "GetCertificate (not implemented in the catalog)"
call sts get-certificate --certificate-signing-request not-a-csr
check "Expect a not-implemented error, as the catalog says"

step "Delete the role, then use the session it issued"
call iam delete-role-policy --role-name "$role" --policy-name list-buckets
call iam delete-role --role-name "$role"
as_session "$tmp/assumed.json" sts get-caller-identity
check "AWS keeps a session valid until it expires, even after the role is gone"

rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** `GetCallerIdentity` (the page's header), `AssumeRole` (Assume a role tab), IAM's
  `ListRoles` (the role picker, with each role's trust policy and maximum session).
- **Common:** `GetSessionToken` (Session token tab), `GetAccessKeyInfo` and
  `DecodeAuthorizationMessage` (Lookups tab).
- **Left out:** `AssumeRoleWithWebIdentity` and `AssumeRoleWithSAML` (the release fetches the
  issuer's keys, so they need a real identity provider; the probe), `GetFederationToken`,
  `GetWebIdentityToken`, `GetScopedCredentials`, `GetDelegatedAccessToken`, `AssumeRoot` (rare,
  or production-only). All stay in the generic console.

### Workflows

- Check who the instance thinks the caller is: the page's header (`GetCallerIdentity`).
- Assume a role a stack created: pick it (roles this account may assume first; service-only
  roles listed apart, with who may assume them, and not pickable), name the session, a lifetime
  up to the role's maximum, and optionally an external ID (prefilled hint when the trust policy
  requires one), a source identity, session tags, managed session policies and an inline session
  policy (`AssumeRole`).
- Use the session in a terminal: copy export lines or a credentials-file profile that include
  the instance's endpoint and CA, so the pasted shell calls this instance, not AWS.
- Start a session from IAM: a role's page has "Assume role", which opens this page with that
  role picked (`/sts?role=<arn>`).
- See the sessions started in this run: role, session name, ARN, expiry; no secrets kept.
- Get a session token for the caller, 15 minutes to 36 hours (`GetSessionToken`).
- Look up an access key's account, or decode an encoded denial (Lookups).

### Layouts

A. **Keep one page, extended (recommended).** `/sts`, "Caller identity" in the left panel. The
   identity on top, then tabs Assume a role, Session token, Lookups; the sessions of this run
   below. Resembles the current page; about 10 files touched.

```
STS / Caller identity
Account 000000000000  ARN arn:aws:iam::000000000000:user/emulator
[Assume a role] [Session token] [Lookups]
  Role [smoke-role ▾]  (this account may assume it · max 1 h)
  Session name [AWS Emulator UI]   Lifetime [3600] s = 1 h
  ▸ More options: external ID, source identity, tags, managed policies, session policy
  [Assume role]
  Role session  arn:aws:sts::…:assumed-role/smoke-role/emulator-ui
  [Reveal] → [Copy as environment variables] [Copy as profile] [Hide]
Sessions this run
  Role | Session name | ARN | Expires
```

B. **Two pages:** Caller identity (identity and lookups) and Role sessions (assume, the sessions
   list). Splits the core task from the header that motivates it; more routes for a one-call
   service.

C. **Session list first** (Leapp's shape): the sessions as the page's main table, Assume role as
   a dialog. Good once "act as a session" exists; today a session can't do anything in the app.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19: "I don't want to be bothered with all
the review"). Built with the probe's facts in the page's copy (keys start `EMUL`; trust,
policies and session policies are enforced), replacing the "partial" note the ontology forbids.

Not built, needing Andrew first: acting as a session inside AWS Emulator UI (idea 2). The engine would
sign calls with credentials the renderer passes, which crosses the IPC boundary with secrets
and changes the protocol: a security trade-off CLAUDE.md says to ask about. The probe shows it
would be worth it: the emulator enforces a session's policies.

The `@aws-sdk/client-sts` package was already a dev dependency. No new term.

## Build

Built 2026-12-19, layout A.

- `features/sts/trust.ts`: who a role's trust policy lets in (this account, anyone, the caller's
  ARN), the principals it names, and the external ID a condition requires. The picker groups
  roles the account may assume apart from the rest, which can't be picked.
- `features/sts/lifetimes.ts` and `duration-field.tsx`: a lifetime between 15 minutes and the
  role's `MaxSessionDuration` (AssumeRole) or 36 hours (GetSessionToken, 12 by default), read
  back in hours and minutes.
- `features/sts/credentials.ts`: export lines and a credentials-file profile with the
  instance's endpoint, region and CA (`AWS_ENDPOINT_URL`, `AWS_REGION`, `AWS_CA_BUNDLE`).
- `assume-role.tsx`: More options with external ID (filled from the trust policy), source
  identity, session tags (`components/pairs-editor.tsx`), managed session policies and the
  inline session policy. `started-sessions.tsx`: the sessions started while the app runs, kept
  in the query cache without credentials.
- `identity-page.tsx`: tabs Assume a role, Session token, Lookups; the copy now states what the
  probe showed. The route takes `?role=<ARN>`, and IAM's role page has Assume role, which opens
  it.
- Tests: `test/sts-console.test.ts` (trust, lifetimes, credentials), `test/sts-map.test.ts`
  (the role's maximum and trust policy). Smoke: from smoke-role's page, Assume role, the trust
  line, the session listed, and the copied lines naming the instance's endpoint and CA.

Checks: `just verify` passed; `just smoke-desktop 9483` passed, screenshot `22-sts.png` looked at.

Left for the next iteration:

- Acting as a session inside AWS Emulator UI (see Decision): ask first.
- Web identity, once there's a local identity provider the release can fetch keys from (the
  Cognito user pool's issuer may be one: probe it).

## Iterations

<One line per pass after the first: date, what changed, why.>
