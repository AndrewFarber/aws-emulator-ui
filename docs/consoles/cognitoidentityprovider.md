# Cognito console (`cognitoidentityprovider`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Security, Identity, & Compliance · Custom console: User pools
(`/cognito`: name, ID, created; create, delete) and a pool's page (`/cognito/$pool`: its
details, then tabs for Users, Groups, App clients and Sign in)

## Research

### Model

153 operations, 132 implemented (JSON 1.1, API 2016-04-18). The model binds no model
resources: everything hangs off a pool's ID (`UserPoolId`), then a username, group name or
client ID. Operations come in three kinds, which matters for a console:

- **Admin operations** (`Admin*`, plus `ListUsers`, `CreateGroup` and the like) are signed with
  the instance's keys. A console calls these.
- **Public operations** (`SignUp`, `ConfirmSignUp`, `InitiateAuth`, `RespondToAuthChallenge`,
  `ForgotPassword`, `ConfirmForgotPassword`, `ResendConfirmationCode`, `GetTokensFromRefreshToken`,
  `RevokeToken`, `GetClientToken`) take a client ID and need no keys. They are what an app calls,
  so a console calls them only to act as an app would (the Sign in tab does).
- **Token operations** (`GetUser`, `UpdateUserAttributes`, `ChangePassword`, `GlobalSignOut`,
  `AssociateSoftwareToken`, `ListDevices`, WebAuthn) take a user's access token: what a
  signed-in user can do to themselves.

The nouns that matter for a console:

- UserPool: `ListUserPools` (paginated; `MaxResults` required), `DescribeUserPool`,
  `CreateUserPool`, `UpdateUserPool` (replaces every setting it isn't given, as AWS documents),
  `DeleteUserPool`. `UserPoolType` carries what a stack set: `UsernameAttributes`,
  `AliasAttributes`, `AutoVerifiedAttributes`, `SchemaAttributes` (standard and `custom:`
  attributes), `Policies` (passwords, sign-in), `MfaConfiguration`, `LambdaConfig` (14
  triggers), `AdminCreateUserConfig` (self sign-up allowed or not), `AccountRecoverySetting`,
  `Domain`, `CustomDomain`, `DeletionProtection`, `UserPoolTier`, `EstimatedNumberOfUsers`,
  `UserPoolTags`, `Arn`.
- User: `ListUsers` (a `Filter` on one standard attribute, `=` or `^=`, `AttributesToGet`,
  `Limit` up to 60), `AdminGetUser` (status, attributes, MFA settings), `AdminCreateUser`
  (`MessageAction` SUPPRESS, `TemporaryPassword`, `UserAttributes`), `AdminSetUserPassword`
  (`Permanent`), `AdminUpdateUserAttributes`, `AdminDeleteUserAttributes`, `AdminConfirmSignUp`,
  `AdminEnableUser`, `AdminDisableUser`, `AdminResetUserPassword`, `AdminUserGlobalSignOut`,
  `AdminDeleteUser`, `AdminSetUserMFAPreference`, `AdminListUserAuthEvents`.
- Group: `ListGroups`, `GetGroup`, `CreateGroup` (description, precedence, IAM role),
  `UpdateGroup`, `DeleteGroup`; membership through `AdminAddUserToGroup`,
  `AdminRemoveUserFromGroup`, `AdminListGroupsForUser`, `ListUsersInGroup`.
- UserPoolClient (app client): `ListUserPoolClients` (IDs and names only),
  `DescribeUserPoolClient` (the secret, auth flows, OAuth flows, scopes, callback and sign-out
  URLs, token validity, attribute permissions), `CreateUserPoolClient`, `UpdateUserPoolClient`
  (can't add or remove a secret), `DeleteUserPoolClient`; secrets through
  `Add/List/DeleteUserPoolClientSecret`.
- Sign-in: `InitiateAuth` and `AdminInitiateAuth` (USER_PASSWORD_AUTH, ADMIN_USER_PASSWORD_AUTH,
  USER_SRP_AUTH, REFRESH_TOKEN_AUTH, CUSTOM_AUTH, USER_AUTH), `RespondToAuthChallenge` and its
  admin form, `GetTokensFromRefreshToken`, `RevokeToken`, `GlobalSignOut`, `GetClientToken`
  (client credentials for machine-to-machine access, as an operation).
- Sign-up: `SignUp`, `ConfirmSignUp`, `ResendConfirmationCode`, `ForgotPassword`,
  `ConfirmForgotPassword`.
- Around the pool: `UserPoolDomain` (create, describe, update, delete), `ResourceServer`
  (custom OAuth scopes), `IdentityProvider` (SAML, OIDC, social), `UserPoolMfaConfig`, tags.
- Production-only nouns: managed login branding, UI customization, terms, user import jobs,
  risk configuration and auth event feedback (threat protection), log delivery, replicas,
  provisioned limits, devices, WebAuthn and TOTP registration.

Not implemented (21): the client ID metadata document (CIMD) policies (5) and client metadata
URLs (2), point-in-time recovery (5), session configuration for pools and clients (4), user
sessions (`ListUserSessions`, `RevokeUserSession`, `AdminListUserSessions`,
`AdminRevokeUserSession`) and `GetDerivedToken`. The only ones a console would want are the
user sessions ("who is signed in"), and a console can do without them.

Resource types: `UserPool`, `UserPoolClient`, `UserPoolDomain`, `UserPoolGroup`,
`UserPoolIdentityProvider`, `UserPoolResourceServer`, `UserPoolUser` and the three identity
pool types are created. Not created: `UserPoolUserToGroupAttachment` (so a stack's group
memberships silently don't exist), `UserPoolRiskConfigurationAttachment`,
`UserPoolUICustomizationAttachment`, `ManagedLoginBranding` and `LogDeliveryConfiguration`.

### Console before iteration 2

Two pages, from `src/frontend/src/features/cognito/` and `src/frontend/src/api/cognito/`:

- **User pools** (`/cognito`): a table of name, ID and created date, from `ListUserPools` (all
  pages); Create user pool (a name, username or email as the username, and a password policy:
  minimum length and four switches); Delete per row, confirmed.
- **A pool** (`/cognito/$pool`, from `DescribeUserPool`): ID, ARN, sign in with, password
  policy in a few words, created date. Then four tabs:
  - **Users:** every user at once (`ListUsers`, all pages) with username, email, status and
    enabled; a row opens its attributes, read-only. Create user (`AdminCreateUser` with
    SUPPRESS: a username, an email, an optional temporary password); Set password
    (`AdminSetUserPassword`, temporary or permanent); Enable or Disable; Delete, confirmed.
  - **Groups:** name, description and created date; a row opens its members
    (`ListUsersInGroup`) with Remove and Add (`AdminAddUserToGroup`). Create group (a name and
    a description); Delete, confirmed.
  - **App clients:** name, client ID, whether it has a secret, auth flows, created date, from
    `ListUserPoolClients` then `DescribeUserPoolClient` per client (the secret never leaves
    `client.ts`). Create app client (a name, a secret or not, four auth flows); Delete.
  - **Sign in:** choose an app client, type a username and password, sign in with
    USER_PASSWORD_AUTH (the SECRET_HASH computed in the app when the client has a secret);
    answer NEW_PASSWORD_REQUIRED; any other challenge is only named. The tokens show hidden
    until revealed, with the ID and access tokens' headers and claims decoded. They live in
    the tab's state, so changing tab loses them.

What's missing or awkward, measured against the use cases below:

- **Getting a token to use elsewhere:** no copy button for any token (the app has
  `components/copy-button.tsx`; Cognito doesn't use it), nor for a pool ID, client ID or ARN.
  A token is reached through three tabs (create client, set password, sign in) and lost on a
  tab change. No "sign in as this user" from the user's row. No refresh
  (`REFRESH_TOKEN_AUTH`), no ADMIN_USER_PASSWORD_AUTH (which needs no password flow on the
  client's side), no machine-to-machine token (`GetClientToken`), no MFA challenge.
- **Sign-ups stuck in UNCONFIRMED:** an app's `SignUp` leaves a user UNCONFIRMED waiting for a
  code that goes nowhere locally. The console has no Confirm (`AdminConfirmSignUp`). The
  emulator (1.0.1325) keeps each code in its own state, logs none, and no operation returns
  one; its custom sender triggers are the only way out, so the app's Inbox (`/inbox`, ontology
  rule 15) captures every code and temporary password through them.
- **Users:** no search (`ListUsers`' `Filter` by email, status or `sub`), so a pool with many
  test users is a long table; no paging, since every page loads first. Attributes are
  read-only: no edit (`AdminUpdateUserAttributes`), so no "mark email verified" and no custom
  attribute such as `custom:tenant`. Create user takes only a username, an email and a
  temporary password: no attributes, no verified email, no permanent password (two steps
  today), no groups. A user's groups (`AdminListGroupsForUser`) aren't shown on the user. No
  reset password, no "sign out everywhere", no MFA settings, no multi-select delete.
- **What a stack configured:** the pool's details show five things. Missing: aliases and
  self sign-up, auto-verified attributes, required and custom attributes, MFA, Lambda
  triggers (and a link to each function in the Lambda console), account recovery, the domain,
  deletion protection, tags, and the issuer and JWKS URLs a token verifier needs. The
  estimated user count is fetched and mapped but not shown.
- **App clients:** no detail and no edit. Not shown: OAuth flows, scopes, callback and
  sign-out URLs, token validity, attribute permissions, prevent user existence errors. The
  secret can't be revealed or copied, though a local app's config needs it. The create form
  offers four of the explicit auth flows (no USER_AUTH, CUSTOM_AUTH) and no OAuth settings.
- **Groups:** precedence is mapped but not shown; create and edit offer no precedence or IAM
  role (`UpdateGroup` isn't used); nothing says a stack's memberships aren't created.
- **Not present at all:** domains, resource servers, identity providers, MFA configuration,
  Lambda triggers, tags.
- **Small things:** the users table's "Enabled" column could fold into the status badge; the
  pool list has no user count; deleting a pool doesn't mention deletion protection.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, the developer guide and what the CDK's
constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| GetUser | 3,808 (IAM has a `GetUserCommand` too) | |
| SignUp | 3,116 | |
| InitiateAuth | 2,384 | 5,304 (may count `admin_initiate_auth(`) |
| ListUsers | 1,984 (IAM's `ListUsersCommand` too) | 166,400 (IAM and others; says little) |
| AdminCreateUser | 1,642 | 8,416 |
| AdminGetUser | 1,612 | |
| ForgotPassword | 1,418 | |
| ConfirmSignUp | 1,172 | |
| AdminAddUserToGroup | 1,050 | |
| AdminSetUserPassword | 1,004 | |
| AdminDeleteUser | 1,002 | |
| GlobalSignOut | 764 | |
| AdminUpdateUserAttributes | 758 | |
| RespondToAuthChallenge | 714 | |
| ListGroups | 537 (IAM's too) | |
| AdminInitiateAuth | 532 | 1,536 |
| AdminListGroupsForUser | 484 | |
| AdminDisableUser | 443 | |
| CreateUserPool | 319 | |
| DescribeUserPool | 312 | |
| AdminConfirmSignUp | 282 | |
| CreateUserPoolClient | 281 | |
| ListUserPools | 173 | |

Counts are GitHub's estimates, with forks, vendored code and tests. Pool and client operations
are low because stacks create pools; app code calls the user and sign-in operations.

- **AWS's SDK examples** (JavaScript v3, read from the code library page; the
  `awsdocs/aws-doc-sdk-examples` repository itself isn't reachable from this session). The
  basics scenario: `SignUp`, `ConfirmSignUp`, `AdminInitiateAuth` (ADMIN_USER_PASSWORD_AUTH,
  answered with MFA_SETUP), `AssociateSoftwareToken`, `VerifySoftwareToken`,
  `AdminInitiateAuth` again, `AdminRespondToAuthChallenge` (SOFTWARE_TOKEN_MFA). A second
  scenario links a PreSignUp trigger to a pool (`UpdateUserPool`), checks the user
  (`AdminGetUser`), signs up, reads the function's logs in CloudWatch Logs, signs in
  (`InitiateAuth`) and deletes the user. Actions also cover `ListUserPools`, `ListUsers`,
  `ResendConfirmationCode`, `RespondToAuthChallenge`, `ConfirmDevice`, `DeleteUser`.
- **The developer guide:** an admin-created user is FORCE_CHANGE_PASSWORD until it answers
  NEW_PASSWORD_REQUIRED, or until `AdminSetUserPassword` with `Permanent` confirms it; a
  self-signed-up user is UNCONFIRMED until `ConfirmSignUp` or `AdminConfirmSignUp`; codes last
  24 hours (sign-up) or 1 hour (reset). Lambda triggers fire on `SignUp`, `AdminCreateUser`,
  confirmation, every sign-in, token generation and refresh, password reset and attribute
  updates.
- **The CDK** (the `aws_cognito` README, read up to its domain section): `UserPool` sets sign-in
  aliases, self sign-up, standard and custom attributes, password policy, MFA, account
  recovery, email and SMS, Lambda triggers (`lambdaTriggers`, `addTrigger`), feature plan,
  passkeys, device tracking and threat protection. `addClient` sets auth flows, OAuth flows,
  scopes, callback and logout URLs, `generateSecret` (exposed as `userPoolClientSecret`),
  `preventUserExistenceErrors`. `addDomain`, `addResourceServer` and the identity provider
  classes (Google, Facebook, Amazon, Apple, OIDC, SAML) add the rest. That
  `userPoolClientSecret` reads the secret through a custom resource calling
  `DescribeUserPoolClient` is general knowledge (unverified); if so, the Deploy page strips it
  and a stack's output loses the secret, which the console can then show. `UserPoolGroup` as
  an L2 (unverified; the excerpt read doesn't reach it). A stack that adds users to groups
  through `CfnUserPoolUserToGroupAttachment` gets nothing (not created, see Model).

Tiers:

- **Core:** `ListUserPools`, `DescribeUserPool`; `ListUsers` (with `Filter`), `AdminGetUser`,
  `AdminCreateUser`, `AdminSetUserPassword`, `AdminDeleteUser`; `ListUserPoolClients`,
  `DescribeUserPoolClient`; `InitiateAuth` and `RespondToAuthChallenge`. App code's own
  `SignUp` and `ConfirmSignUp` are core too, so the console must show and fix what they leave
  (`AdminConfirmSignUp`).
- **Common:** `AdminUpdateUserAttributes` and `AdminDeleteUserAttributes`; groups (`ListGroups`,
  `CreateGroup`, `UpdateGroup`, `DeleteGroup`, `AdminAddUserToGroup`,
  `AdminRemoveUserFromGroup`, `AdminListGroupsForUser`, `ListUsersInGroup`);
  `AdminEnableUser`, `AdminDisableUser`, `AdminResetUserPassword`, `AdminUserGlobalSignOut`;
  `AdminInitiateAuth`, `GetTokensFromRefreshToken`, `GetUser` (what the app sees with a
  token), `GetClientToken` and `ListResourceServers` (machine-to-machine scopes);
  `CreateUserPool`, `CreateUserPoolClient`, `UpdateUserPoolClient`, `DeleteUserPool`,
  `DeleteUserPoolClient`; reading `LambdaConfig`, `GetUserPoolMfaConfig`, the domain.
- **Rare or production-only:** identity providers (they need a real external IdP), TOTP and
  WebAuthn registration, devices, managed login branding, UI customization, terms, user import
  jobs, threat protection (`AdminListUserAuthEvents`, risk configuration; a PLUS-tier feature),
  log delivery, replicas, provisioned limits, client secret rotation, tags; and the 21 not
  implemented.

### Use cases

For a person running the emulator locally, most frequent first:

1. Get a token for a test user, to call their own API (an API Gateway authorizer, an app's
   middleware) with `Authorization: Bearer …`: sign in, copy the ID or access token, refresh
   it when it expires.
2. Seed test users: several users with known permanent passwords, verified emails, custom
   attributes (`custom:tenant`) and group memberships, CONFIRMED and ready to sign in.
3. See what their app or a stack created: a user by email, their status, attributes and
   groups; a pool's settings (aliases, attributes, policy, triggers, MFA, domain); an app
   client's flows, URLs, scopes and secret, to fill in their app's config.
4. Unstick a sign-up their app made: the user is UNCONFIRMED, no email arrives, so confirm it
   (or find the code), or mark the email verified.
5. Check a token's claims: groups, custom attributes, scopes, expiry, and what a pre token
   generation trigger added; and the issuer and JWKS URL a verifier needs.
6. Trigger a flow and watch it: sign up, sign in, reset a password, and see the Lambda
   triggers' logs in the CloudWatch Logs console.
7. Test edge cases: a disabled user, a temporary password, a reset password, a signed-out
   (revoked) token, a client with a secret.
8. Reset state: delete test users, or a whole pool (which a domain or deletion protection
   blocks).
9. Get a machine-to-machine token for a resource server's scope (`GetClientToken`).

### How AWS presents it

Researched 2026-12-18 from the Cognito developer guide; items marked (unverified) come from
general knowledge of the console, not from a page read.

- **Navigation:** User pools, then a pool, then its menus: Users, Groups, App clients,
  Sign-up, and an Overview reached after creation. The full menu (Overview; Applications: App
  clients; User management: Users, Groups; Authentication: Authentication methods, Sign-in,
  Sign-up, Extensions for Lambda triggers; Branding: Domain, Managed login; Security: Threat
  protection, Log streaming) is (unverified).
  [getting-started-user-pools](https://docs.aws.amazon.com/cognito/latest/developerguide/getting-started-user-pools.html)
- **Create user pool:** a wizard that starts from an application type (single-page app,
  traditional web app, machine-to-machine), then sign-in identifiers (username, email, phone),
  required attributes and a return URL; it creates the pool and an app client together, then
  shows example code. It lists settings that can't change later: client secret, preferred
  username, case sensitivity.
- **Users:** a prefix search ("starts with") on one property at a time (username, email,
  phone, last name; custom attributes aren't searchable); a user's page shows its attributes
  and an Actions menu (Reset password, Disable user access, Enable user access, Confirm);
  Delete from the list. Attributes are edited from the Users menu, including marking an email
  or phone verified.
  [how-to-manage-user-accounts](https://docs.aws.amazon.com/cognito/latest/developerguide/how-to-manage-user-accounts.html),
  [user-pool-settings-attributes](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html),
  [signing-up-users-in-your-app](https://docs.aws.amazon.com/cognito/latest/developerguide/signing-up-users-in-your-app.html)
- **Create user:** an invitation (SMS, email, or "Don't send an invitation"), a username, and
  a password to type or generate. Statuses shown with console labels: Force change password,
  Registered (Unconfirmed), Password reset required, Confirmed.
  [how-to-create-user-accounts](https://docs.aws.amazon.com/cognito/latest/developerguide/how-to-create-user-accounts.html)
- **Groups:** create with a name, description, precedence and IAM role, and add existing users
  in the same form. The docs explain the token claims: `cognito:groups`, `cognito:roles`, and
  `cognito:preferred_role` from the lowest precedence.
  [cognito-user-pools-user-groups](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-user-groups.html)
- **App clients:** an application type sets defaults (a secret for traditional web and
  machine-to-machine apps); a client's page has tabs, among them Attribute permissions, and
  token expiration is set per client; OAuth settings are callback URLs, sign-out URLs, a
  default redirect URI, identity providers, OpenID scopes, grant types and custom scopes. A
  "Quick setup guide" tab shows example code. Whether the secret can be shown and copied is
  (unverified).
  [user-pool-settings-client-apps](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-client-apps.html)
- **Sign-up and attributes:** the Sign-up menu holds required attributes, custom attributes
  (add only, string or number, mutable or not) and "Cognito-assisted verification and
  confirmation".
- **Lambda triggers:** one per event (pre sign-up, post confirmation, pre and post
  authentication, the three custom challenge triggers, pre token generation, migrate user,
  custom message, custom senders), each naming the operations that fire it.
  [lambda-triggers](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-working-with-lambda-triggers.html)
- **API reference for `ListUsers`:** filters on `username`, `email`, `phone_number`, `name`,
  `given_name`, `family_name`, `preferred_username`, `cognito:user_status`, `status`, `sub`; one
  attribute at a time; `Limit` up to 60.
  [API_ListUsers](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_ListUsers.html)

AWS's console has no way to sign in as a user and see the tokens; its managed login page does
that through a browser (unverified).

### How others present it

- **LocalStack:** confirmation codes aren't sent but written to the container's log
  (`Confirmation code for Cognito user …: 125796`); each pool serves its JWKS at
  `/.well-known/jwks.json` under the issuer; triggers include user migration and the
  federation ones; a domain serves `/oauth2/token`, `/oauth2/authorize` and `/login`. Its
  resource browser creates, edits and removes pools, groups and users, and shows a pool's
  details, groups and users. Worth taking: show where codes go; give the JWKS URL.
  [localstack cognito](https://docs.localstack.cloud/aws/services/cognito/)
- **Firebase Authentication emulator:** the Emulator Suite UI shows and edits emulated users
  and has an Add user button; email links and SMS codes that would have been sent are printed
  to the terminal and served by emulator-only REST endpoints, and another endpoint clears every
  account. Worth taking: codes readable where the person is; "clear all users" for a reset.
  The UI's list and edit forms weren't in the parts read.
  [connect_auth](https://firebase.google.com/docs/emulator-suite/connect_auth)
- **Microsoft Entra admin center (All users):** columns chosen and reordered by the person,
  filters on many properties, endless scrolling instead of "Load more", a link that shares
  the list as set up; a user's profile has Overview (counts of groups and apps), Monitoring and Properties,
  edited per category with a pencil. Worth taking: a user page that sums up groups and
  attributes; edit attributes in place.
  [users-search-enhanced](https://learn.microsoft.com/en-us/entra/identity/users/users-search-enhanced)
- **Keycloak admin console:** Add user needs only a username; a user's page has an Attributes
  tab; its contents list also has setting a password, required actions per user, impersonating
  a user, the user's sessions and auditing events (only the contents list was read for those).
  Worth taking: "impersonate", here "sign in as this user" from the user's page.
  [server_admin](https://www.keycloak.org/docs/latest/server_admin/index.html)
- **cognito-local** (a local Cognito emulator): not read; the fetch service's limit for
  github.com stopped two tries. That it prints confirmation codes to its console is
  (unverified).
- **Google Cloud Identity Platform users page:** not read; the page failed to load at its site.

Ideas ranked for a person running the emulator locally:

1. "Sign in as" from a user's row or page, getting tokens in one step (ADMIN_USER_PASSWORD_AUTH
   or USER_PASSWORD_AUTH through a chosen client, answering NEW_PASSWORD_REQUIRED), with copy
   buttons for each token and for `Bearer <token>`, the claims decoded, the expiry counting
   down and a Refresh. Keycloak's impersonation, made for tokens; AWS's console has nothing
   like it.
2. One "Create user" that seeds a ready user: email, phone, any attribute including the `custom:`
   ones the pool defines, verified email, a permanent password, groups; CONFIRMED in one
   go (AWS's form plus Firebase's Add user).
3. Confirm an UNCONFIRMED user, and show where the emulator puts codes if it puts them
   anywhere the engine can read (LocalStack and Firebase log them). Depends on the probe, and
   on ontology rule 5: the app reads no emulator files, so only through the engine.
4. Search users by email, username, status or `sub` (AWS's prefix search on one attribute).
5. A user's page or side panel: status, enabled, attributes edited in place (mark verified),
   groups with add and remove, and Actions: reset password, disable, sign out everywhere,
   delete (AWS's user page, Entra's profile).
6. A pool overview of what the stack set: sign-in aliases, required and custom attributes,
   password policy, MFA, each Lambda trigger linked to its function in the Lambda console,
   domain, deletion protection, the issuer and JWKS URLs to copy (LocalStack gives the JWKS).
7. An app client's page: flows, OAuth settings, scopes, token validity, attribute permissions,
   and the secret revealed and copied on demand.
8. Groups with precedence and IAM role, editable, and a note that stack memberships
   (`UserPoolUserToGroupAttachment`) aren't created.
9. Reset: delete several users at once, or every user of a pool (Firebase's clear accounts).
10. A machine-to-machine token for a resource server's scope (`GetClientToken`).

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **Pools, clients, users, groups** as AWS: an email pool's username is the `sub`; AdminCreateUser
  leaves FORCE_CHANGE_PASSWORD; NEW_PASSWORD_REQUIRED is answered; AdminSetUserPassword
  `--permanent` makes a user CONFIRMED in one step; a client with a secret needs SECRET_HASH.
- **Tokens are real:** ID and access tokens carry `aud` or `client_id`, `token_use`, email,
  `cognito:username`, `cognito:groups` (by precedence), an hour's life; the issuer is
  `<endpoint>/<pool>`, and the instance serves `.well-known/jwks.json` (the token's `kid`) and
  `.well-known/openid-configuration` there. Refresh works; GetUser and UpdateUserAttributes with
  the access token work.
- **ListUsers filters** (prefix on email, exact status) and pages; an attribute the pool doesn't
  define is refused.
- **SignUp** leaves UNCONFIRMED; the code isn't anywhere the probe could read (a wrong one is
  `CodeMismatchException`); AdminConfirmSignUp confirms. A weak password is
  `InvalidPasswordException`.
- **Enforcement:** a disabled user can't sign in and their access token stops working;
  GlobalSignOut, AdminUserGlobalSignOut and RevokeToken revoke tokens.
- A PreSignUp trigger naming a missing function fails SignUp (`UnexpectedLambdaException`).

What it should look for, from the model and AWS's docs:

- IDs and shapes: pool IDs as `<region>_<id>`; `DescribeUserPool` returning `Arn`,
  `EstimatedNumberOfUsers`, `SchemaAttributes` with `custom:` names, `LambdaConfig`,
  `Domain`, `DeletionProtection`; `DescribeUserPoolClient` returning the secret and AWS's
  token validity defaults (60 minutes, 30 days).
- Users in an email pool: the username a UUID, the email an alias `AdminGetUser` accepts;
  `sub` set; statuses FORCE_CHANGE_PASSWORD, CONFIRMED, UNCONFIRMED, RESET_REQUIRED as
  documented.
- Sign-in: NEW_PASSWORD_REQUIRED and its answer; refresh; ADMIN_USER_PASSWORD_AUTH; a client
  with a secret refused without SECRET_HASH; a disabled user refused.
- Tokens: `iss` (and whether the JWKS is served under it, at
  `/<pool>/.well-known/jwks.json`), `aud` or `client_id`, `token_use`, `cognito:username`,
  `cognito:groups` in precedence order, custom attributes in the ID token, `exp` an hour on.
- `ListUsers`: `Filter` with `^=` and `=` on email and `cognito:user_status`,
  `AttributesToGet`, `Limit` and `PaginationToken`.
- Attributes: updating `email_verified` and a custom attribute, deleting one, and refusing an
  attribute the pool doesn't define.
- Sign-up: where the confirmation code goes (the emulator's log?); `ConfirmSignUp` with a wrong
  code; `AdminConfirmSignUp`.
- Sign-out and revocation: `GlobalSignOut`, `AdminUserGlobalSignOut`, `RevokeToken`, and
  whether old access and refresh tokens are then refused.
- Lambda triggers: whether a PreSignUp trigger is invoked at all.
- Domains, resource servers, `GetClientToken` with a client credentials client.
- Deletes: a pool with a domain, a pool with deletion protection (both refused on AWS).

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes Cognito user pools on a throwaway emulator: the core and common
# operations in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 \
#     bash probe-cognitoidentityprovider.sh
set -uo pipefail

idp() { aws cognito-idp "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
# The claims of a JWT, decoded (no signature check).
claims() { cut -d. -f2 <<<"$1" | tr '_-' '/+' | base64 -d 2>/dev/null | jq -c .; }
# USER_PASSWORD_AUTH through a client: sign_in <client> <username> <password> [secret hash]
sign_in() {
  local params="USERNAME=$2,PASSWORD=$3${4:+,SECRET_HASH=$4}"
  idp initiate-auth --client-id "$1" --auth-flow USER_PASSWORD_AUTH --auth-parameters "$params"
}
pw='Probe-pass1!'
alice=alice@example.com
bob=bob@example.com

step "CreateUserPool: email as username, auto-verified email, a custom attribute"
policy="MinimumLength=8,RequireUppercase=true,RequireLowercase=true,RequireNumbers=true"
pool="$(aws cognito-idp create-user-pool --pool-name probe-pool --output json \
  --username-attributes email --auto-verified-attributes email \
  --schema 'Name=tenant,AttributeDataType=String,Mutable=true' \
  --policies "PasswordPolicy={$policy}" | jq -r .UserPool.Id)"
P=(--user-pool-id "$pool")
echo "pool: $pool"
check "the ID looks like us-east-1_XXXXXXXXX"

step "ListUserPools (MaxResults is required), DescribeUserPool"
idp list-user-pools --max-results 60 --query 'UserPools[].[Id,Name,CreationDate]'
idp describe-user-pool "${P[@]}" --query 'UserPool.{Arn:Arn,Users:EstimatedNumberOfUsers,
  UsernameAttributes:UsernameAttributes,AutoVerified:AutoVerifiedAttributes,
  Mfa:MfaConfiguration,Deletion:DeletionProtection,Lambda:LambdaConfig,Domain:Domain,
  AdminOnly:AdminCreateUserConfig,Tier:UserPoolTier,
  Custom:SchemaAttributes[?starts_with(Name, `custom:`)].Name}'
check "Arn, EstimatedNumberOfUsers, custom:tenant in SchemaAttributes, DeletionProtection INACTIVE"

step "CreateUserPoolClient without a secret, then with one; DescribeUserPoolClient"
client="$(aws cognito-idp create-user-pool-client "${P[@]}" --client-name probe-public \
  --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_ADMIN_USER_PASSWORD_AUTH \
  ALLOW_REFRESH_TOKEN_AUTH --output json | jq -r .UserPoolClient.ClientId)"
confidential="$(aws cognito-idp create-user-pool-client "${P[@]}" --output json \
  --client-name probe-confidential --generate-secret \
  --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH)"
sclient="$(jq -r .UserPoolClient.ClientId <<<"$confidential")"
ssecret="$(jq -r .UserPoolClient.ClientSecret <<<"$confidential")"
idp describe-user-pool-client "${P[@]}" --client-id "$client" --query 'UserPoolClient.{
  Flows:ExplicitAuthFlows,Access:AccessTokenValidity,Id:IdTokenValidity,
  Refresh:RefreshTokenValidity,Units:TokenValidityUnits,Read:ReadAttributes,
  Revocation:EnableTokenRevocation}'
idp list-user-pool-clients "${P[@]}" --max-results 60
[ "$ssecret" != null ] && echo "secret returned" || check "no ClientSecret at CreateUserPoolClient"
check "AWS defaults: access and ID tokens 60 minutes, refresh 30 days, revocation on"

step "AdminCreateUser (SUPPRESS, temporary password, email verified, custom attribute)"
idp admin-create-user "${P[@]}" --username "$alice" --message-action SUPPRESS \
  --temporary-password "$pw" --user-attributes "Name=email,Value=$alice" \
  Name=email_verified,Value=true Name=custom:tenant,Value=acme \
  --query 'User.{Username:Username,Status:UserStatus,Enabled:Enabled,Attributes:Attributes}'
check "Username is a UUID (sub) in an email pool; status FORCE_CHANGE_PASSWORD; sub set"

step "AdminGetUser by email (an alias of the username)"
idp admin-get-user "${P[@]}" --username "$alice" \
  --query '{Username:Username,Status:UserStatus,Attributes:UserAttributes}'

step "InitiateAuth with the temporary password: NEW_PASSWORD_REQUIRED, then answer it"
auth="$(sign_in "$client" "$alice" "$pw")"
jq '{ChallengeName,Parameters:.ChallengeParameters}' <<<"$auth" || echo "$auth"
session="$(jq -r .Session <<<"$auth")"
uid="$(jq -r --arg u "$alice" '.ChallengeParameters.USER_ID_FOR_SRP // $u' <<<"$auth")"
idp respond-to-auth-challenge --client-id "$client" --challenge-name NEW_PASSWORD_REQUIRED \
  --session "$session" --challenge-responses "USERNAME=$uid,NEW_PASSWORD=$pw-2" \
  --query '{Tokens:AuthenticationResult!=null,ExpiresIn:AuthenticationResult.ExpiresIn}'
idp admin-get-user "${P[@]}" --username "$alice" --query UserStatus
check "status CONFIRMED after the challenge"

step "Second user: AdminCreateUser, AdminSetUserPassword --permanent"
idp admin-create-user "${P[@]}" --username "$bob" --message-action SUPPRESS \
  --user-attributes "Name=email,Value=$bob" --query User.UserStatus
idp admin-set-user-password "${P[@]}" --username "$bob" --password "$pw" --permanent
idp admin-get-user "${P[@]}" --username "$bob" --query UserStatus
check "CONFIRMED in one step (AWS's way to confirm an admin-created user)"

step "Groups: CreateGroup with precedence, add bob, list both ways, GetGroup, UpdateGroup"
idp create-group "${P[@]}" --group-name admins --description Admins --precedence 1
idp create-group "${P[@]}" --group-name readers --precedence 5
idp admin-add-user-to-group "${P[@]}" --username "$bob" --group-name admins
idp admin-add-user-to-group "${P[@]}" --username "$bob" --group-name readers
idp list-groups "${P[@]}" --query 'Groups[].[GroupName,Precedence]'
idp admin-list-groups-for-user "${P[@]}" --username "$bob" --query 'Groups[].GroupName'
idp list-users-in-group "${P[@]}" --group-name admins --query 'Users[].Username'
idp get-group "${P[@]}" --group-name admins
idp update-group "${P[@]}" --group-name readers --description 'Read only' --precedence 4

step "InitiateAuth as bob: the tokens' claims"
tokens="$(sign_in "$client" "$bob" "$pw")"
id="$(jq -r .AuthenticationResult.IdToken <<<"$tokens")"
access="$(jq -r .AuthenticationResult.AccessToken <<<"$tokens")"
refresh="$(jq -r .AuthenticationResult.RefreshToken <<<"$tokens")"
echo "ID token:"
claims "$id"
echo "Access token:"
claims "$access"
check "iss: <endpoint>/<pool>? (AWS: https://cognito-idp.<region>.amazonaws.com/<pool>)"
check "ID: aud = client, token_use id, email, email_verified, cognito:username, cognito:groups"
check "access: client_id, token_use access, scope aws.cognito.signin.user.admin, cognito:groups"
check "groups ordered by precedence; exp - iat = 3600"

step "The issuer's JWKS (what aws-jwt-verify and API authorizers fetch)"
claims "$id" | jq -r .iss
for path in jwks.json openid-configuration; do
  curl -s --cacert "$EMULATOR_CA" "$EMULATOR_ENDPOINT/$pool/.well-known/$path" | head -c 300
  echo
done
check "a JWKS whose kid matches the token header's kid; where it is served if not here"

step "GetUser and UpdateUserAttributes with the access token (what an app sees)"
idp get-user --access-token "$access" --query '{Username:Username,Attributes:UserAttributes}'
idp update-user-attributes --access-token "$access" --user-attributes Name=name,Value=Bob

step "REFRESH_TOKEN_AUTH, and GetTokensFromRefreshToken"
idp initiate-auth --client-id "$client" --auth-flow REFRESH_TOKEN_AUTH \
  --auth-parameters "REFRESH_TOKEN=$refresh" \
  --query '{Id:AuthenticationResult.IdToken!=null,Refresh:AuthenticationResult.RefreshToken}'
idp get-tokens-from-refresh-token --client-id "$client" --refresh-token "$refresh" \
  --query '{Id:AuthenticationResult.IdToken!=null}'
check "no new refresh token unless rotation is on"

step "AdminInitiateAuth (ADMIN_USER_PASSWORD_AUTH)"
idp admin-initiate-auth "${P[@]}" --client-id "$client" --auth-flow ADMIN_USER_PASSWORD_AUTH \
  --auth-parameters "USERNAME=$bob,PASSWORD=$pw" --query '{Tokens:AuthenticationResult!=null}'

step "A client with a secret: without SECRET_HASH (AWS: NotAuthorizedException), then with it"
sign_in "$sclient" "$bob" "$pw" | head -c 300
echo
hash="$(printf '%s' "$bob$sclient" | openssl dgst -sha256 -hmac "$ssecret" -binary | base64)"
sign_in "$sclient" "$bob" "$pw" "$hash" | jq '.AuthenticationResult != null'

step "ListUsers: all, with a Filter (email prefix, status), AttributesToGet, Limit paging"
for i in $(seq 1 5); do
  idp admin-create-user "${P[@]}" --username "user$i@example.com" --message-action SUPPRESS \
    --user-attributes "Name=email,Value=user$i@example.com" >/dev/null
done
idp list-users "${P[@]}" --query 'Users[].[Username,UserStatus,Enabled]'
idp list-users "${P[@]}" --filter 'email ^= "user"' --query 'length(Users)'
idp list-users "${P[@]}" --filter 'cognito:user_status = "CONFIRMED"' \
  --query 'Users[].Attributes[?Name==`email`].Value'
idp list-users "${P[@]}" --attributes-to-get email --query 'Users[0].Attributes'
aws cognito-idp list-users "${P[@]}" --limit 3 --no-paginate --output json |
  jq '{n: (.Users | length), token: (.PaginationToken != null)}'
check "the filter matches 5, then 2; Limit 3 of 7 gives a PaginationToken"
idp describe-user-pool "${P[@]}" --query UserPool.EstimatedNumberOfUsers

step "AdminUpdateUserAttributes (mark verified, custom attribute), AdminDeleteUserAttributes"
u1=user1@example.com
idp admin-update-user-attributes "${P[@]}" --username "$u1" --user-attributes \
  Name=email_verified,Value=true Name=custom:tenant,Value=globex Name=given_name,Value=Uno
idp admin-delete-user-attributes "${P[@]}" --username "$u1" --user-attribute-names given_name
idp admin-get-user "${P[@]}" --username "$u1" --query UserAttributes
idp admin-update-user-attributes "${P[@]}" --username "$u1" \
  --user-attributes Name=custom:nope,Value=x
check "an attribute the pool doesn't define is refused (InvalidParameterException)"

step "SignUp: UNCONFIRMED; where does the code go? A wrong code; AdminConfirmSignUp"
carol=carol@example.com
idp sign-up --client-id "$client" --username "$carol" --password "$pw" \
  --user-attributes "Name=email,Value=$carol"
idp admin-get-user "${P[@]}" --username "$carol" --query UserStatus
idp resend-confirmation-code --client-id "$client" --username "$carol"
idp confirm-sign-up --client-id "$client" --username "$carol" --confirmation-code 000000
check "CodeMismatchException; look in the emulator's log for the code (LocalStack logs it)"
idp admin-confirm-sign-up "${P[@]}" --username "$carol"
idp admin-get-user "${P[@]}" --username "$carol" \
  --query '{Status:UserStatus,Verified:UserAttributes[?Name==`email_verified`].Value}'
check "CONFIRMED; AWS leaves email_verified false after AdminConfirmSignUp"

step "SignUp with a password that breaks the policy"
idp sign-up --client-id "$client" --username dave@example.com --password short \
  --user-attributes Name=email,Value=dave@example.com
check "InvalidPasswordException"

step "AdminDisableUser: sign-in refused, the old access token too; AdminEnableUser"
idp admin-disable-user "${P[@]}" --username "$bob"
sign_in "$client" "$bob" "$pw" | head -c 300
echo
check "NotAuthorizedException: User is disabled"
idp get-user --access-token "$access" --query Username
check "AWS: the disabled user's access token stops working"
idp admin-enable-user "${P[@]}" --username "$bob"

step "Sign out: GlobalSignOut, AdminUserGlobalSignOut, RevokeToken"
tokens="$(sign_in "$client" "$bob" "$pw")"
access="$(jq -r .AuthenticationResult.AccessToken <<<"$tokens")"
refresh="$(jq -r .AuthenticationResult.RefreshToken <<<"$tokens")"
idp global-sign-out --access-token "$access"
idp get-user --access-token "$access" --query Username
check "NotAuthorizedException: Access Token has been revoked"
idp initiate-auth --client-id "$client" --auth-flow REFRESH_TOKEN_AUTH \
  --auth-parameters "REFRESH_TOKEN=$refresh" --query 'AuthenticationResult!=null'
check "the refresh token is refused too"
idp admin-user-global-sign-out "${P[@]}" --username "$alice"
tokens="$(sign_in "$client" "$bob" "$pw")"
refresh="$(jq -r .AuthenticationResult.RefreshToken <<<"$tokens")"
idp revoke-token --client-id "$client" --token "$refresh"
idp initiate-auth --client-id "$client" --auth-flow REFRESH_TOKEN_AUTH \
  --auth-parameters "REFRESH_TOKEN=$refresh" --query 'AuthenticationResult!=null'
check "a revoked refresh token is refused"

step "Passwords: AdminResetUserPassword, ForgotPassword, ConfirmForgotPassword (wrong code)"
idp admin-reset-user-password "${P[@]}" --username user2@example.com
idp admin-get-user "${P[@]}" --username user2@example.com --query UserStatus
check "RESET_REQUIRED (AWS sends a code; where does it go here?)"
idp forgot-password --client-id "$client" --username "$bob"
idp confirm-forgot-password --client-id "$client" --username "$bob" \
  --confirmation-code 000000 --password "$pw-3"
check "CodeDeliveryDetails from ForgotPassword; CodeMismatchException for the wrong code"

step "Lambda triggers: PreSignUp set to a function that doesn't exist, then SignUp"
idp update-user-pool "${P[@]}" --auto-verified-attributes email \
  --lambda-config 'PreSignUp=arn:aws:lambda:us-east-1:000000000000:function:missing'
idp describe-user-pool "${P[@]}" --query UserPool.LambdaConfig
check "UpdateUserPool resets settings it isn't given (AWS documents this)"
idp sign-up --client-id "$client" --username erin@example.com --password "$pw" \
  --user-attributes Name=email,Value=erin@example.com
check "AWS: an error from the trigger; here, is the trigger called at all?"
idp update-user-pool "${P[@]}" --auto-verified-attributes email --lambda-config '{}'

step "Domain and resource server; GetClientToken (machine to machine)"
idp create-user-pool-domain "${P[@]}" --domain "probe-$RANDOM"
domain="$(aws cognito-idp describe-user-pool "${P[@]}" --output json | jq -r .UserPool.Domain)"
echo "domain: $domain"
idp create-resource-server "${P[@]}" --identifier api --name api \
  --scopes ScopeName=read,ScopeDescription=Read
idp list-resource-servers "${P[@]}" --max-results 50
m2m="$(aws cognito-idp create-user-pool-client "${P[@]}" --client-name probe-m2m \
  --generate-secret --allowed-o-auth-flows client_credentials --allowed-o-auth-scopes api/read \
  --allowed-o-auth-flows-user-pool-client --output json)"
idp get-client-token --client-id "$(jq -r .UserPoolClient.ClientId <<<"$m2m")" \
  --client-secret "$(jq -r .UserPoolClient.ClientSecret <<<"$m2m")" --scopes api/read
check "an access token with scope api/read, or which error"

step "MFA config, tags, user auth events (threat protection)"
idp get-user-pool-mfa-config "${P[@]}"
arn="$(aws cognito-idp describe-user-pool "${P[@]}" --output json | jq -r .UserPool.Arn)"
idp tag-resource --resource-arn "$arn" --tags env=probe
idp list-tags-for-resource --resource-arn "$arn"
idp admin-list-user-auth-events "${P[@]}" --username "$bob" --max-results 10
check "AWS refuses auth events without threat protection (UserPoolAddOnNotEnabledException)"

step "Deletes: a user, a group, a client"
idp admin-delete-user "${P[@]}" --username user5@example.com
idp admin-get-user "${P[@]}" --username user5@example.com
check "UserNotFoundException"
idp delete-group "${P[@]}" --group-name readers
idp admin-list-groups-for-user "${P[@]}" --username "$bob" --query 'Groups[].GroupName'
idp delete-user-pool-client "${P[@]}" --client-id "$sclient"

step "DeleteUserPool: with a domain (AWS refuses), with deletion protection (refused), then"
idp delete-user-pool "${P[@]}"
check "AWS: InvalidParameterException while the pool has a domain"
idp delete-user-pool-domain "${P[@]}" --domain "$domain"
idp update-user-pool "${P[@]}" --deletion-protection ACTIVE --auto-verified-attributes email
idp delete-user-pool "${P[@]}"
check "AWS: refused while DeletionProtection is ACTIVE"
idp update-user-pool "${P[@]}" --deletion-protection INACTIVE --auto-verified-attributes email
idp delete-user-pool "${P[@]}"
idp list-user-pools --max-results 60 --query 'UserPools[].Id'
```

## Plan

### Operations

- **Core:** ListUserPools, DescribeUserPool, CreateUserPool, ListUsers, AdminCreateUser,
  AdminSetUserPassword, AdminDeleteUser, InitiateAuth (as now).
- **Common:** ListUsers with a Filter (search), AdminAddUserToGroup (at creation),
  AdminConfirmSignUp, AdminUserGlobalSignOut, AdminDisableUser and AdminEnableUser (as now).
- **Left out:** reading sign-up codes (nothing the engine can read holds them), the pool's
  triggers and settings in full, app client pages, M2M tokens (next iteration).

### Workflows

- Seed a ready user in one step: email (verified), a permanent password (CONFIRMED at once),
  custom attributes, groups.
- Sign in as a user from their row: the Sign in tab opens with them filled in.
- Find a user by email, username, status or sub.
- Confirm an UNCONFIRMED user; sign a user out everywhere.
- Copy the pool's issuer and JWKS URLs, which the instance serves, for an API's JWT settings.

### Layouts

A. **Keep the pool's tabs, extended (recommended).** Users gains search and row actions; the
   pool's details gain the issuer and JWKS; Create user grows.

B. **A user's page** with attributes and actions, as AWS's. More routes; the row's actions and
   attributes panel cover what people do here.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term;
`@aws-sdk/client-cognito-identity-provider` was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/cognito/cognito-data.ts`: ListUsers filters (a prefix for email and username, a
  whole value for status and sub) and the issuer and JWKS URLs.
- `api/cognito`: AdminCreateUser with attributes and a verified email, then a permanent password
  and groups; ListUsers with a filter; AdminConfirmSignUp; AdminUserGlobalSignOut.
- `create-user-dialog.tsx`: email verified, a password permanent or temporary, other attributes,
  groups. `users-tab.tsx`: search, Sign in as, Confirm, Sign out everywhere.
  `user-pool-page.tsx`: controlled tabs, issuer and JWKS URLs with copy. `sign-in-tab.tsx`: starts
  from the chosen user.
- Tests: `test/cognito-data.test.ts`. Smoke: a user CONFIRMED at creation, found by search,
  signed in as from the row.

Left for the next iteration:

- A pool's triggers linked to Lambda, its settings in full; app client pages; deleting several
  users; machine-to-machine tokens.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
