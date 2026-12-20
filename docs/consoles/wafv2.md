# WAF console (`wafv2`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Security, Identity, & Compliance · Custom console: Web ACLs
(`/waf/acls`: name, ID, description, capacity used, per scope; create, delete) and a web ACL's
page (`/waf/acls/$acl`: details, rules with add, edit and delete, associations, sampled
requests); IP sets (`/waf/ipsets`: name, version, addresses, description, per scope; create,
edit addresses, delete)

## Research

### Model

64 operations, 63 implemented (awsJson1_1, API 2019-07-29). The model binds no model
resources, so the generic console groups by noun. The only operation not implemented is
`GetRevenueStatistics` (bot monetization), which no console here needs.

Every WAF item lives in a **scope**, `REGIONAL` or `CLOUDFRONT` (the second only in
us-east-1, with `global` in its ARN), and is named by scope, name and ID together. Every change
takes the **lock token** from the last read and fails with `WAFOptimisticLockException` when
it's stale. `UpdateWebACL`, `UpdateRuleGroup`, `UpdateIPSet` and `UpdateRegexPatternSet`
replace the whole item, so a console reads it, changes one part and sends all of it back.

The nouns that matter for a console:

- WebACL: `ListWebACLs`, `GetWebACL`, `CreateWebACL`, `UpdateWebACL`, `DeleteWebACL`; its
  rules live inside it (no per-rule operations), and `CheckCapacity` prices a set of rules in
  WCUs (web ACL capacity units)
- Association: `AssociateWebACL`, `DisassociateWebACL`, `ListResourcesForWebACL` (one
  resource type per call), `GetWebACLForResource`; CloudFront distributions name their web
  ACL themselves (`WebACLId` in the distribution's configuration)
- IPSet, RegexPatternSet: list, get, create, update, delete each; rules refer to them by ARN
- RuleGroup: list, get, create, update, delete; a fixed capacity set at creation
- Managed rule groups: `ListAvailableManagedRuleGroups`, `DescribeManagedRuleGroup` (its
  rules, capacity and labels), `ListAvailableManagedRuleGroupVersions`
- What it decided: `GetSampledRequests` (by metric name, last three hours, up to 500),
  `GetRateBasedStatementManagedKeys` (the IPs a rate-based rule is blocking now)
- LoggingConfiguration: put, get, list, delete (destinations: a CloudWatch Logs log group,
  S3 bucket or Firehose stream whose name starts `aws-waf-logs-`)
- Tags: `TagResource`, `UntagResource`, `ListTagsForResource`
- Production-only nouns: APIKey (CAPTCHA and challenge JavaScript integration), ManagedRuleSet
  and its versions (for vendors selling rule groups), MobileSdkRelease, PermissionPolicy
  (sharing a rule group with other accounts), FirewallManagerRuleGroups, Event and EventActor
  (bot events), RevenueStatistics and SettlementRecord (monetization),
  TopPathStatisticsByTraffic, DescribeAllManagedProducts

Resource types: `AWS::WAFv2::WebACL`, `AWS::WAFv2::WebACLAssociation`, `AWS::WAFv2::IPSet`,
`AWS::WAFv2::RegexPatternSet` and `AWS::WAFv2::RuleGroup` are all created.
`AWS::WAFv2::LoggingConfiguration`, which the CDK offers as `CfnLoggingConfiguration`, isn't
among the release's recognised resource types at all, so a stack's logging configuration is
not created (the Deploy page lists it).

### Console before iteration 2

14 files in `features/waf/` and 3 in `api/waf/`, built before this skill existed (no notes
until now). The smoke test creates an IP set, a web ACL and a rule blocking it (`31-waf`).

- **Web ACLs** (`/waf/acls`): a scope picker (Regional or CloudFront), then name (a link), ID,
  description, capacity used in WCUs, and delete per row. Listing reads every web ACL with
  `GetWebACL` too, since the list has no capacity. **Create web ACL**: scope, name,
  description, default action; no rules; metrics and samples on under the web ACL's name.
- **A web ACL's page** (`/waf/acls/$acl`, by ID; it lists both scopes to find which holds it):
  Details (ARN, ID, description, default action, capacity, label namespace); **Rules** by
  priority (priority, name, action, a one-line statement summary) with add, edit and delete
  through one dialog with six kinds: IP set match, rate-based, geo match, string match (URI
  path, query string or one header), managed rule group (with "only count matches") and JSON
  (any rule); **Associations** for a Regional web ACL (every resource type queried, type and
  ARN listed, remove per row; associate by picking a Cognito user pool or typing an ARN; the
  copy says this emulator checks requests only for Cognito user pools), and a note for a
  CloudFront one; **Sampled requests** for the default action or one rule's metric name (time,
  action, client IP, method and URI, rule in group), with a refresh button.
- **IP sets** (`/waf/ipsets`): scope picker; name and ID, IPv4 or IPv6, the first addresses,
  description; create (CIDR blocks one per line, checked before WAF sees them), edit
  addresses, delete. Lock conflicts get their own message (`errors.ts`).

What's missing or awkward, against the use cases below:

- **Half of what a stack creates has no page.** Rule groups and regex pattern sets aren't
  listed anywhere; a rule referring to one shows "RuleGroupReference statement" or
  "RegexPatternSetReference statement" with no link. Logging configuration and tags aren't
  shown. A managed rule group's rules, its version and its rule action overrides aren't
  shown, and the form can't set them (only all-or-nothing Count).
- **No whole configuration to read.** A person comparing with their CDK code (which is L1 only, so
  it's written as WAF's own JSON) can see one rule's JSON in the edit dialog, but not the web
  ACL's, and not a rule group's.
- **Testing a rule is slow.** Switching a rule between Block and Count means opening the edit
  dialog; there's no "Count" switch per row and no web-ACL-wide test mode. Priorities are typed
  numbers; reordering means editing each rule. The default action and description can't be
  changed after creation.
- **Sampled requests are thin.** No request headers, labels, response code, country or
  population size; no "last N minutes" choice; the list doesn't follow a trigger (no polling
  after the person signs in through the protected pool). Nothing points at the log group
  when logging is on.
- **Associations are one-way.** Only Cognito user pools are offered from a list; API Gateway
  REST stages, AppSync APIs and load balancers are typed ARNs. Other consoles (Cognito, the
  CloudFront distribution's web ACL dialog, which takes a typed ARN) don't say which web ACL
  protects their item (`GetWebACLForResource`).
- **IP sets don't say where they're used**, so a delete fails with WAF's error
  (`WAFAssociatedItemException`) and the person hunts for the rule. Editing an IP set's
  description isn't offered, and adding one address means rewriting the list.
- **Cost of listing.** The web ACL list calls `GetWebACL` per web ACL, the IP set list
  `GetIPSet` per set, and Associations makes eight `ListResourcesForWebACL` calls; fine at
  local sizes, worth keeping in mind for a page that lists both scopes at once.
- **Smaller:** no copy buttons for ARN or ID; the scope resets to Regional on each visit;
  string match can't use a regex pattern set, size constraint, SQL injection or XSS
  statements, or nested AND/OR/NOT (JSON only); rule visibility (metric name, samples on) is
  always set by the app and not editable.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK creates.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| GetWebACL | 129 | 950 |
| ListWebACLs | 125 | 701 |
| GetIPSet | 130 | 524 |
| CreateWebACL | 123 | 505 |
| UpdateIPSet | 130 | 411 |
| UpdateWebACL | 117 | 343 |
| CreateRuleGroup | | 312 |
| AssociateWebACL | 88 | 260 |
| GetWebACLForResource | 70 | 225 |
| GetSampledRequests | | 213 |
| PutLoggingConfiguration | | 129 |
| CreateRegexPatternSet | | 80 |
| ListIPSets | 132 | |
| CreateIPSet | 127 | |
| DeleteWebACL | 108 | |
| DisassociateWebACL | 65 | |

Counts are GitHub's estimates, with forks, vendored SDKs and tests. The TypeScript counts are
flat (65 to 132) and small, which looks like copies of the SDK and its mocks more than use;
they say little beyond "web ACLs and IP sets first, associations second". The Python names are
shared with WAF Classic's `waf` and `waf-regional` clients and with moto's implementation, so
they're inflated, but the order (reads of web ACLs and IP sets, then updates, then rule groups,
associations, samples and logging) matches the other signals.

- **AWS's code library:** one action, `CreateWebAcl`, and one scenario, "Getting started with
  web application firewalls" (Bash and the AWS CLI): create a CloudFront-scope web ACL, add a
  user-agent string match rule (Count) by `GetWebACL` then `UpdateWebACL` with its lock token,
  add `AWSManagedRulesCommonRuleSet` (Count) the same way, associate it with a distribution,
  and clean up (disassociate, `GetWebACL`, `DeleteWebACL`), retrying on
  `WAFOptimisticLockException`.
  [code library](https://docs.aws.amazon.com/code-library/latest/ug/wafv2_code_examples.html),
  [scenario](https://docs.aws.amazon.com/code-library/latest/ug/wafv2_example_wafv2_GettingStarted_052_section.html)
- **The CDK:** `aws-cdk-lib/aws-wafv2` has no L2 constructs, only `CfnWebACL`,
  `CfnWebACLAssociation`, `CfnIPSet`, `CfnRuleGroup`, `CfnRegexPatternSet` and
  `CfnLoggingConfiguration`, written as WAF's own JSON (Construct Hub's community libraries
  wrap them). So a stack holds web ACLs with inline rules, managed rule groups with overrides,
  IP sets, regex pattern sets, rule groups and associations, and maybe a logging
  configuration, which this release doesn't create.
  [aws_wafv2](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_wafv2-readme.html)

Tiers:

- **Core:** ListWebACLs, GetWebACL, CreateWebACL, UpdateWebACL, DeleteWebACL; ListIPSets,
  GetIPSet, CreateIPSet, UpdateIPSet, DeleteIPSet. The top of every count, the getting-started
  scenario, and two of the CDK's five created types.
- **Common:** AssociateWebACL, DisassociateWebACL, ListResourcesForWebACL,
  GetWebACLForResource (the CDK's `CfnWebACLAssociation`; how a person checks what's
  protected); ListAvailableManagedRuleGroups, DescribeManagedRuleGroup (managed groups are in
  almost every real web ACL, and the scenario); GetSampledRequests (the only way to see a
  decision locally); RuleGroup and RegexPatternSet list, get, create, update and delete (CDK
  types, 312 and 80); the LoggingConfiguration operations (129); tags; CheckCapacity (cheap,
  shows a rule's WCUs before saving); GetRateBasedStatementManagedKeys (to see a rate rule
  trip).
- **Rare or production-only:** API keys (CAPTCHA and challenge integration in a browser),
  managed rule sets and their versions (vendors only), mobile SDK releases, permission
  policies (cross-account sharing), Firewall Manager, bot events and event actors,
  monetization statistics and settlement records, top path statistics,
  `ListAvailableManagedRuleGroupVersions` (versions matter in production rollouts).

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack created: a web ACL's rules in order with their actions, the managed groups
   and their overrides, the IP sets, regex pattern sets and rule groups the rules refer to,
   what the web ACL protects, and its logging; ideally as the same JSON their CDK code wrote.
2. Trigger a request and see what WAF decided: sign in to the protected user pool (the one
   kind of item this release checks, per the current console's copy), then see which rule
   matched, with what action and labels, in sampled requests or the log group.
3. Block or unblock themselves quickly: add `127.0.0.1/32` to an IP set or take it out; switch
   a rule, or a managed group's rule, between Block and Count to test without locking out the
   app.
4. Change a rule and try again: edit a statement, reorder priorities, change the default
   action, and check the capacity stays under the limit.
5. Check, from the protected item's side, which web ACL is in front of it: a user pool, an API
   stage, a distribution.
6. Reset state: take a web ACL off what it protects, turn logging off, delete it, then the
   rule groups and sets it used, in that order, since WAF refuses to delete items in use.
7. Seed by hand: create an IP set, a web ACL with one rule and an association, for code that
   reads WAF's configuration (rarer, since stacks usually create them).

### How AWS presents it

Researched 2026-12-18 from the AWS WAF developer guide and API reference; items marked
(unverified) come from general knowledge of the console, not from a page read. AWS now has two
consoles: the standard one, and a new one that calls web ACLs "protection packs" and shows
each as a card with a side pane to edit it.

- **Navigation:** web ACLs, IP sets, regex pattern sets, rule groups, and AWS Marketplace in
  the left pane (unverified as a set beyond web ACLs and IP sets); a Region or "Global
  (CloudFront)" picker on the list (unverified).
  [web-acl-editing](https://docs.aws.amazon.com/waf/latest/developerguide/web-acl-editing.html),
  [waf-ip-set-managing](https://docs.aws.amazon.com/waf/latest/developerguide/waf-ip-set-managing.html)
- **Create web ACL** is a six-step wizard: describe it (name, description, CloudWatch metric
  name, resource type CloudFront or Regional, Region, inspection size limit, associated
  resources), add rules and rule groups (managed groups by a toggle per group with Edit for
  overrides and a scope-down statement; your own rule groups; a rule builder with a visual
  editor one level deep, or a **Rule JSON editor**), default action and token domains, **set
  rule priority** by moving rules up and down (numbers assigned on save), configure metrics,
  review.
  [web-acl-creating](https://docs.aws.amazon.com/waf/latest/developerguide/web-acl-creating.html)
- **A web ACL's page** has tabs: **Rules** (rules, capacity used, default action, CAPTCHA and
  challenge settings, token domains), **Associated AWS resources** (inspection size limit for
  CloudFront; add or remove AWS items in the same Region), **Custom response bodies**,
  **Logging and metrics** (logging, Security Lake, sampled requests on or off, data
  protection, CloudWatch metrics), and a **Traffic overview** with dashboards. Each setting is
  edited on its own and saved back to the web ACL. Renaming a rule doesn't rename its metric.
  [web-acl-editing](https://docs.aws.amazon.com/waf/latest/developerguide/web-acl-editing.html)
- **Managed rule groups:** Edit on the group in a web ACL's rules sets its version, an
  **Override rule actions** choice per rule (any action; Count for testing), a scope-down
  statement, and "Override rule group action" (Count only).
  [waf-using-managed-rule-groups](https://docs.aws.amazon.com/waf/latest/developerguide/waf-using-managed-rule-groups.html)
- **Sampled requests:** an "All rules graph" over the chosen time range, and a table of the
  last 3 hours (up to 100 matched and 100 default-action requests): metric name ("Default"
  when no rule matched), source IP, URI, rule inside rule group, action, time; choosing the URI
  shows the request's details.
  [web-acl-testing-view-sample](https://docs.aws.amazon.com/waf/latest/developerguide/web-acl-testing-view-sample.html)
  The API adds country, headers, HTTP version, labels, response code sent, inserted headers,
  CAPTCHA and challenge results, weight and the population sampled.
  [GetSampledRequests](https://docs.aws.amazon.com/waf/latest/APIReference/API_GetSampledRequests.html)
- **IP sets:** create and delete from the IP sets list; a name can't change. Deleting an IP
  set, regex pattern set or rule group that a web ACL uses gets a warning, but AWS says it
  can't always tell.
  [waf-ip-set-managing](https://docs.aws.amazon.com/waf/latest/developerguide/waf-ip-set-managing.html)
- **Associations:** `AssociateWebACL` takes every regional type (load balancers, API Gateway
  REST stages, AppSync, Cognito user pools, App Runner, Verified Access, Amplify, AgentCore
  gateways) but not CloudFront, whose distribution names the web ACL. A new web ACL may be
  "unavailable" to associate for a few minutes while it propagates.
  [AssociateWebACL](https://docs.aws.amazon.com/waf/latest/APIReference/API_AssociateWebACL.html)
- **Updates:** `UpdateWebACL` "completely replaces the mutable specifications"; AWS's three
  steps are get it, change it, send all of it back.
  [UpdateWebACL](https://docs.aws.amazon.com/waf/latest/APIReference/API_UpdateWebACL.html)
- **Logging to CloudWatch Logs:** the log group must start with `aws-waf-logs-`, in the web
  ACL's Region; streams are named `Region_web-acl-name_N`.
  [logging-cw-logs](https://docs.aws.amazon.com/waf/latest/developerguide/logging-cw-logs.html)
- (unverified) A "Download web ACL as JSON" action on the web ACL's page, and a rules table
  with name, action and priority columns.

### How others present it

- **Google Cloud Armor:** policies are a list ("Cloud Armor policies") opening to a policy
  page; each rule has a priority (lowest first, no two alike) and a **preview mode**: its
  action is only noted in monitoring and logs, and evaluation goes on to the next rule. Every
  policy has a default rule at the highest priority number (2147483647) that can't be deleted.
  Logs record both the rule that matched and the rule previewed. Worth taking: preview as a
  property of a rule, shown on its row, and logs that say "would have matched".
  [create-security-policies](https://docs.cloud.google.com/armor/docs/create-security-policies),
  [security-policy-overview](https://docs.cloud.google.com/armor/docs/security-policy-overview)
  The rules page itself ("Create and view security policy rules") wasn't read: web search was
  out of budget and its address wasn't known, so its basic and advanced modes are
  (unverified).
- **Azure WAF (Front Door):** a create flow with Basics and **Association** tabs (profile,
  domain or route scope, and domains already associated with another policy shown greyed
  out); a policy-wide **Detection** or **Prevention** mode on the Overview page (Detection
  logs, blocks nothing, and is the default); separate **Custom rules** and **Managed rules**
  pages, where managed rules are a table to tick and **Disable** or **Change action** in
  bulk. Worth taking: one switch for the whole web ACL to test it, the association picker that
  shows what's already taken, and bulk overrides of managed rules.
  [waf-front-door-create-portal](https://learn.microsoft.com/azure/web-application-firewall/afds/waf-front-door-create-portal)
  The custom rules page refused the fetch (client error), so the custom rule form is
  (unverified): name, status, rule type (match or rate limit), priority, conditions, action.
- **LocalStack:** WAFv2 offers 31 of 59 operations (web ACLs, associations, rule groups, IP
  sets, regex pattern sets, logging, tags) in its paid tier, without persistence; the page
  shows only configuration operations and doesn't say that requests are checked. No WAF page
  in its resource browser (LocalStack's name for its UI) is mentioned.
  [localstack waf](https://docs.localstack.cloud/aws/services/waf/)
- No desktop or local tool made for WAF was found (web search was out of budget, so this is
  only from the pages above).

Ideas ranked for a person running the emulator locally:

1. **Count as a switch** on each rule's row and on each rule of a managed group, and a
   web-ACL-wide test mode (Azure's Detection, Cloud Armor's preview), so testing a rule never
   locks the person out. In WAF terms: a rule's action to Count, a managed group's
   `RuleActionOverrides`, and the group's `OverrideAction` Count.
2. **What it decided, right after a trigger:** sampled requests that refresh while open, with
   headers, labels, response code and country on a row's details (AWS's URI click), "matched
   by" for every rule at once (AWS's graph), and the log group's latest events when logging
   is on, linking to the CloudWatch Logs console.
3. **The whole web ACL as JSON**, read-only and copyable, beside the rules table (AWS's rule
   JSON editor and download (unverified)); the closest thing to the person's CDK code, since
   the CDK has only L1 constructs.
4. **Reorder rules by moving them** and let the console renumber priorities (AWS's "Set rule
   priority"), with the capacity from `CheckCapacity` shown before save.
5. **Every item a stack creates gets a page:** rule groups (rules, capacity) and regex pattern
   sets beside IP sets, each saying which web ACLs and rule groups use it, so a delete in use
   is explained before it fails (AWS's warning, done reliably from the instance's own data).
6. **Associations from both sides:** pick a user pool, REST API stage, AppSync API or load
   balancer from the instance instead of typing its ARN, greying out those already taken by
   another web ACL (Azure); and show "protected by" in the Cognito and CloudFront consoles
   with `GetWebACLForResource`.
7. **Add or remove one address** in an IP set ("block my IP": `127.0.0.1/32`), instead of
   rewriting the list.
8. **Managed groups explained:** their rules, labels and capacity from
   `DescribeManagedRuleGroup` in the picker, as AWS's console shows them.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **IP sets, regex pattern sets, rule groups, web ACLs** create, list, get and update with lock
  tokens; a stale token fails with `WAFOptimisticLockException`; bad CIDRs, duplicate priorities
  and unknown ARNs are refused; deleting a set or group a web ACL uses fails with
  `WAFAssociatedItemException`. Managed rule groups list with AWS's names and capacities;
  CheckCapacity and a web ACL's capacity add up.
- **Enforcement is real:** with `127.0.0.1/32` in a blocked IP set and the web ACL on a Cognito
  user pool, a sign-in failed with `ForbiddenException` ("Request not allowed due to WAF
  block"); with the rule set to Count, the sign-in went through.
- **Sampled requests** came back empty for the blocked sign-in; a COUNT sample appeared after the
  switch. **Logging** to an `aws-waf-logs-*` group wrote one JSON event per decided request.
- Tags, associations (GetWebACLForResource, ListResourcesForWebACL), rate-based managed keys and
  the CloudFront scope behave as AWS documents.

What the probe should look for, from the model and AWS's docs:

- IP sets: CIDR checking (a bad block and a bare address are refused on AWS); a stale lock
  token answers `WAFOptimisticLockException`; whether an update without a description keeps
  it (AWS replaces the whole set, so it's dropped; the current console sends it back).
- Managed rule groups: whether `ListAvailableManagedRuleGroups` lists AWS's groups with their
  names, and `DescribeManagedRuleGroup` gives rules, labels and capacity (CommonRuleSet is 700
  WCUs on AWS); whether versions are listed.
- `CheckCapacity` and a web ACL's `Capacity`: real WCUs, or zero.
- Rule groups and regex pattern sets: create, get, update, and a web ACL rule referring to
  them; delete while in use answers `WAFAssociatedItemException`, for IP sets too.
- `UpdateWebACL`: a stale token, two rules at one priority, and a rule naming an IP set that
  doesn't exist are refused; members left out are dropped.
- `ListWebACLs` with `Limit`: whether `NextMarker` comes back on the last page (the current
  console stops on an empty page because it does).
- Associations: a Cognito user pool by ARN; `GetWebACLForResource` and
  `ListResourcesForWebACL` with and without a resource type (AWS's default is load
  balancers); an ARN of something that doesn't exist (refused or kept); a CloudFront ARN
  (refused, as AWS documents).
- Enforcement: signing in to the protected pool with `127.0.0.1/32` in a blocking IP set is
  refused (which error, and does it name WAF); with the rule on Count it succeeds; which
  samples `GetSampledRequests` returns for the rule's and the web ACL's metric names, with
  which members filled (action, labels, headers, response code, population size); whether the
  managed group in Count adds labels; whether a rate-based rule's managed keys ever list an
  address.
- Logging: a log group without the `aws-waf-logs-` prefix is refused; with it, whether log
  events arrive and in AWS's JSON format.
- Tags on a web ACL; a CLOUDFRONT-scope web ACL's ARN (`global/webacl`); deleting a web ACL
  while associated or logging (AWS refuses the first in some cases (unverified)), then the
  clean-up order.

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes WAF (v2) on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-wafv2.sh
set -uo pipefail

export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
w() { aws wafv2 "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
lock_ipset() { aws wafv2 get-ip-set --scope REGIONAL --name probe-ips --id "$ips_id" --output json | jq -r .LockToken; }
lock_acl() { aws wafv2 get-web-acl --scope REGIONAL --name probe-acl --id "$acl_id" --output json | jq -r .LockToken; }

step "CreateIPSet (REGIONAL, IPv4), ListIPSets, GetIPSet"
ips="$(aws wafv2 create-ip-set --scope REGIONAL --name probe-ips --ip-address-version IPV4 \
  --addresses 198.51.100.0/24 --description "probe set" --output json)"
echo "$ips" | jq .Summary
ips_id="$(echo "$ips" | jq -r .Summary.Id)"
ips_arn="$(echo "$ips" | jq -r .Summary.ARN)"
check "ARN looks like arn:aws:wafv2:us-east-1:<account>:regional/ipset/probe-ips/<id>"
w list-ip-sets --scope REGIONAL --query 'IPSets[].[Name,Id,LockToken]'
w get-ip-set --scope REGIONAL --name probe-ips --id "$ips_id"

step "CreateIPSet with a bad CIDR, and with a host address not in CIDR form (AWS: WAFInvalidParameterException)"
w create-ip-set --scope REGIONAL --name probe-bad --ip-address-version IPV4 --addresses 300.1.1.1/32
w create-ip-set --scope REGIONAL --name probe-bare --ip-address-version IPV4 --addresses 10.0.0.1

step "UpdateIPSet with the current lock token, then with the old one (AWS: WAFOptimisticLockException)"
old="$(lock_ipset)"
w update-ip-set --scope REGIONAL --name probe-ips --id "$ips_id" --lock-token "$old" \
  --addresses 198.51.100.0/24 127.0.0.1/32
w update-ip-set --scope REGIONAL --name probe-ips --id "$ips_id" --lock-token "$old" \
  --addresses 198.51.100.0/24
check "the second update fails with WAFOptimisticLockException"
w get-ip-set --scope REGIONAL --name probe-ips --id "$ips_id" --query 'IPSet.{Addresses:Addresses,Description:Description}'
check "Description kept or dropped after an update that left it out (AWS: replaced, so dropped)"

step "CreateRegexPatternSet, GetRegexPatternSet"
rps="$(aws wafv2 create-regex-pattern-set --scope REGIONAL --name probe-regex \
  --regular-expression-list RegexString='^/admin' RegexString='\.php$' --output json)"
rps_arn="$(echo "$rps" | jq -r .Summary.ARN)"
rps_id="$(echo "$rps" | jq -r .Summary.Id)"
w get-regex-pattern-set --scope REGIONAL --name probe-regex --id "$rps_id"

step "ListAvailableManagedRuleGroups, DescribeManagedRuleGroup, versions"
w list-available-managed-rule-groups --scope REGIONAL --query 'ManagedRuleGroups[].[VendorName,Name]'
w describe-managed-rule-group --scope REGIONAL --vendor-name AWS --name AWSManagedRulesCommonRuleSet \
  --query '{Capacity:Capacity,Rules:Rules[].Name,Labels:AvailableLabels[0:3]}'
w list-available-managed-rule-group-versions --scope REGIONAL --vendor-name AWS \
  --name AWSManagedRulesCommonRuleSet
check "managed groups listed with AWS's names and capacities (CommonRuleSet: 700 WCUs)"

step "CheckCapacity, then CreateRuleGroup with a regex rule"
rg_rules="$(jq -nc --arg arn "$rps_arn" '[{Name:"block-admin",Priority:0,Action:{Block:{}},
  Statement:{RegexPatternSetReferenceStatement:{ARN:$arn,FieldToMatch:{UriPath:{}},
  TextTransformations:[{Priority:0,Type:"NONE"}]}},
  VisibilityConfig:{SampledRequestsEnabled:true,CloudWatchMetricsEnabled:true,MetricName:"block-admin"}}]')"
w check-capacity --scope REGIONAL --rules "$rg_rules"
rg="$(aws wafv2 create-rule-group --scope REGIONAL --name probe-group --capacity 50 \
  --rules "$rg_rules" --output json \
  --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=probe-group)"
rg_arn="$(echo "$rg" | jq -r .Summary.ARN)"
rg_id="$(echo "$rg" | jq -r .Summary.Id)"
w get-rule-group --scope REGIONAL --name probe-group --id "$rg_id" --query 'RuleGroup.{Capacity:Capacity,Rules:Rules[].Name}'

step "CreateWebACL with an IP set rule, a rate rule, the rule group and a managed group"
acl_rules="$(jq -nc --arg ips "$ips_arn" --arg rg "$rg_arn" '[
 {Name:"block-ips",Priority:0,Action:{Block:{}},Statement:{IPSetReferenceStatement:{ARN:$ips}},
  VisibilityConfig:{SampledRequestsEnabled:true,CloudWatchMetricsEnabled:true,MetricName:"block-ips"}},
 {Name:"rate",Priority:1,Action:{Block:{}},Statement:{RateBasedStatement:{Limit:100,AggregateKeyType:"IP"}},
  VisibilityConfig:{SampledRequestsEnabled:true,CloudWatchMetricsEnabled:true,MetricName:"rate"}},
 {Name:"my-group",Priority:2,OverrideAction:{None:{}},Statement:{RuleGroupReferenceStatement:{ARN:$rg}},
  VisibilityConfig:{SampledRequestsEnabled:true,CloudWatchMetricsEnabled:true,MetricName:"my-group"}},
 {Name:"common",Priority:3,OverrideAction:{Count:{}},Statement:{ManagedRuleGroupStatement:
  {VendorName:"AWS",Name:"AWSManagedRulesCommonRuleSet"}},
  VisibilityConfig:{SampledRequestsEnabled:true,CloudWatchMetricsEnabled:true,MetricName:"common"}}]')"
acl="$(aws wafv2 create-web-acl --scope REGIONAL --name probe-acl --default-action Allow={} \
  --rules "$acl_rules" --output json \
  --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=probe-acl)"
echo "$acl" | jq .Summary
acl_id="$(echo "$acl" | jq -r .Summary.Id)"
acl_arn="$(echo "$acl" | jq -r .Summary.ARN)"

step "ListWebACLs, GetWebACL: capacity, rules in priority order, label namespace"
w list-web-acls --scope REGIONAL --query 'WebACLs[].[Name,Id]'
w get-web-acl --scope REGIONAL --name probe-acl --id "$acl_id" \
  --query 'WebACL.{Capacity:Capacity,Rules:Rules[].[Priority,Name],LabelNamespace:LabelNamespace,ManagedByFirewallManager:ManagedByFirewallManager}'
check "Capacity sums the rules' WCUs (AWS: IP set 1, rate 2+, group 50, CommonRuleSet 700)"

step "Pagination: three more web ACLs, ListWebACLs with Limit 2 and NextMarker"
for i in 1 2 3; do
  aws wafv2 create-web-acl --scope REGIONAL --name "probe-page-$i" --default-action Block={} \
    --visibility-config SampledRequestsEnabled=false,CloudWatchMetricsEnabled=false,MetricName="page$i" >/dev/null
done
p1="$(aws wafv2 list-web-acls --scope REGIONAL --limit 2 --output json)"
echo "$p1" | jq '{names:[.WebACLs[].Name],NextMarker}'
m="$(echo "$p1" | jq -r .NextMarker)"
aws wafv2 list-web-acls --scope REGIONAL --limit 2 --next-marker "$m" --output json | jq '{names:[.WebACLs[].Name],NextMarker}'
check "a marker on the last page too (the console's client says WAF does that; AWS documents it)"

step "UpdateWebACL: change the default action and one rule's action; then with a stale token"
stale="$(lock_acl)"
new_rules="$(echo "$acl_rules" | jq -c '.[0].Action={Count:{}}')"
w update-web-acl --scope REGIONAL --name probe-acl --id "$acl_id" --lock-token "$stale" \
  --default-action Block={} --rules "$new_rules" \
  --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=probe-acl
w update-web-acl --scope REGIONAL --name probe-acl --id "$acl_id" --lock-token "$stale" \
  --default-action Allow={} --rules "$acl_rules" \
  --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=probe-acl
check "the second update fails with WAFOptimisticLockException"
w get-web-acl --scope REGIONAL --name probe-acl --id "$acl_id" --query 'WebACL.{Default:DefaultAction,First:Rules[0].Action}'

step "UpdateWebACL with two rules at one priority, and with an unknown IP set ARN (AWS: refused)"
dup="$(echo "$acl_rules" | jq -c '.[1].Priority=0')"
w update-web-acl --scope REGIONAL --name probe-acl --id "$acl_id" --lock-token "$(lock_acl)" \
  --default-action Allow={} --rules "$dup" \
  --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=probe-acl
bad="$(echo "$acl_rules" | jq -c '.[0].Statement.IPSetReferenceStatement.ARN+="x"')"
w update-web-acl --scope REGIONAL --name probe-acl --id "$acl_id" --lock-token "$(lock_acl)" \
  --default-action Allow={} --rules "$bad" \
  --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=probe-acl

step "DeleteIPSet and DeleteRuleGroup while a web ACL uses them (AWS: WAFAssociatedItemException)"
w delete-ip-set --scope REGIONAL --name probe-ips --id "$ips_id" --lock-token "$(lock_ipset)"
rg_lock="$(aws wafv2 get-rule-group --scope REGIONAL --name probe-group --id "$rg_id" --output json | jq -r .LockToken)"
w delete-rule-group --scope REGIONAL --name probe-group --id "$rg_id" --lock-token "$rg_lock"

step "Tags: TagResource, ListTagsForResource, UntagResource"
w tag-resource --resource-arn "$acl_arn" --tags Key=env,Value=dev Key=stack,Value=probe
w list-tags-for-resource --resource-arn "$acl_arn"
w untag-resource --resource-arn "$acl_arn" --tag-keys stack
w list-tags-for-resource --resource-arn "$acl_arn" --query 'TagInfoForResource.TagList'

step "Logging: a log group named aws-waf-logs-*, PutLoggingConfiguration, Get, List"
aws logs create-log-group --log-group-name aws-waf-logs-probe
lg_arn="$(aws logs describe-log-groups --log-group-name-prefix aws-waf-logs-probe --output json | jq -r '.logGroups[0].arn' | sed 's/:\*$//')"
w put-logging-configuration --logging-configuration "ResourceArn=$acl_arn,LogDestinationConfigs=$lg_arn"
w get-logging-configuration --resource-arn "$acl_arn"
w list-logging-configurations --scope REGIONAL
aws logs create-log-group --log-group-name not-waf-prefix
w put-logging-configuration --logging-configuration \
  "ResourceArn=$acl_arn,LogDestinationConfigs=arn:aws:logs:us-east-1:000000000000:log-group:not-waf-prefix"
check "a destination without the aws-waf-logs- prefix is refused (AWS: WAFInvalidParameterException)"

step "A Cognito user pool to associate, sign in through: AssociateWebACL, GetWebACLForResource"
pool="$(aws cognito-idp create-user-pool --pool-name probe-pool --output json | jq -r .UserPool.Id)"
pool_arn="$(aws cognito-idp describe-user-pool --user-pool-id "$pool" --output json | jq -r .UserPool.Arn)"
client="$(aws cognito-idp create-user-pool-client --user-pool-id "$pool" --client-name probe \
  --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH --output json | jq -r .UserPoolClient.ClientId)"
aws cognito-idp admin-create-user --user-pool-id "$pool" --username probe-user --message-action SUPPRESS >/dev/null
aws cognito-idp admin-set-user-password --user-pool-id "$pool" --username probe-user \
  --password 'Probe-pass-123!' --permanent
w associate-web-acl --web-acl-arn "$acl_arn" --resource-arn "$pool_arn"
w get-web-acl-for-resource --resource-arn "$pool_arn" --query 'WebACL.Name'
w list-resources-for-web-acl --web-acl-arn "$acl_arn" --resource-type COGNITO_USER_POOL
w list-resources-for-web-acl --web-acl-arn "$acl_arn"
check "ListResourcesForWebACL without ResourceType (AWS: Application Load Balancers only)"
w associate-web-acl --web-acl-arn "$acl_arn" \
  --resource-arn "arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/nope/123"
check "an ARN of a load balancer that doesn't exist: refused (WAFNonexistentItemException) or kept"

step "Trigger: sign in while 127.0.0.1/32 is in the blocked IP set, then GetSampledRequests"
aws cognito-idp initiate-auth --client-id "$client" --auth-flow USER_PASSWORD_AUTH \
  --auth-parameters USERNAME=probe-user,PASSWORD='Probe-pass-123!' --output json 2>&1 | head -5
check "blocked: which error, and does Cognito's error name WAF (AWS: ForbiddenException)"
now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
start="$(date -u -d '-2 hours' +%Y-%m-%dT%H:%M:%SZ)"
for metric in block-ips probe-acl common; do
  w get-sampled-requests --web-acl-arn "$acl_arn" --rule-metric-name "$metric" --scope REGIONAL \
    --time-window "StartTime=$start,EndTime=$now" --max-items 100 \
    --query '{Population:PopulationSize,Samples:SampledRequests[].{Action:Action,Ip:Request.ClientIP,Uri:Request.URI,Rule:RuleNameWithinRuleGroup,Labels:Labels,Code:ResponseCodeSent}}'
done
check "a sample under block-ips with Action BLOCK; none under the default action yet"
aws logs filter-log-events --log-group-name aws-waf-logs-probe --limit 3 --output json 2>&1 | jq -c '.events[]?.message' | head -3
check "a log event per decided request, and its format (AWS: JSON with action, terminatingRuleId, httpRequest)"

step "Count instead of Block: set block-ips to Count, sign in again, sample again"
count_rules="$(echo "$acl_rules" | jq -c '.[0].Action={Count:{}}')"
w update-web-acl --scope REGIONAL --name probe-acl --id "$acl_id" --lock-token "$(lock_acl)" \
  --default-action Allow={} --rules "$count_rules" \
  --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=probe-acl
aws cognito-idp initiate-auth --client-id "$client" --auth-flow USER_PASSWORD_AUTH \
  --auth-parameters USERNAME=probe-user,PASSWORD='Probe-pass-123!' --query 'AuthenticationResult.TokenType' 2>&1
now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
w get-sampled-requests --web-acl-arn "$acl_arn" --rule-metric-name block-ips --scope REGIONAL \
  --time-window "StartTime=$start,EndTime=$now" --max-items 100 --query 'SampledRequests[].Action'
check "sign-in succeeds, and a COUNT sample appears; the managed group in Count mode adds labels"

step "Rate-based rule: GetRateBasedStatementManagedKeys after a burst of sign-ins"
for _ in $(seq 1 15); do
  aws cognito-idp initiate-auth --client-id "$client" --auth-flow USER_PASSWORD_AUTH \
    --auth-parameters USERNAME=probe-user,PASSWORD=wrong >/dev/null 2>&1
done
w get-rate-based-statement-managed-keys --scope REGIONAL --web-acl-name probe-acl \
  --web-acl-id "$acl_id" --rule-name rate
check "the managed keys list 127.0.0.1 only past the limit (100 in 5 minutes on AWS; 15 is under)"

step "CLOUDFRONT scope: a web ACL in us-east-1, its ARN says global"
cf="$(aws wafv2 create-web-acl --scope CLOUDFRONT --name probe-cf --default-action Allow={} \
  --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=probe-cf --output json)"
echo "$cf" | jq -r .Summary.ARN
w list-web-acls --scope CLOUDFRONT --query 'WebACLs[].Name'
check "AssociateWebACL with a CloudFront distribution ARN is refused, as AWS documents"

step "Clean up: disassociate, delete logging, web ACLs, rule group, sets (each with a fresh token)"
w disassociate-web-acl --resource-arn "$pool_arn"
w get-web-acl-for-resource --resource-arn "$pool_arn"
w delete-logging-configuration --resource-arn "$acl_arn"
w delete-web-acl --scope REGIONAL --name probe-acl --id "$acl_id" --lock-token "$(lock_acl)"
for row in $(aws wafv2 list-web-acls --scope REGIONAL --output json | jq -r '.WebACLs[] | "\(.Name),\(.Id),\(.LockToken)"'); do
  IFS=, read -r n i t <<<"$row"
  w delete-web-acl --scope REGIONAL --name "$n" --id "$i" --lock-token "$t"
done
cf_id="$(echo "$cf" | jq -r .Summary.Id)"
cf_lock="$(aws wafv2 get-web-acl --scope CLOUDFRONT --name probe-cf --id "$cf_id" --output json | jq -r .LockToken)"
w delete-web-acl --scope CLOUDFRONT --name probe-cf --id "$cf_id" --lock-token "$cf_lock"
rg_lock="$(aws wafv2 get-rule-group --scope REGIONAL --name probe-group --id "$rg_id" --output json | jq -r .LockToken)"
w delete-rule-group --scope REGIONAL --name probe-group --id "$rg_id" --lock-token "$rg_lock"
rps_lock="$(aws wafv2 get-regex-pattern-set --scope REGIONAL --name probe-regex --id "$rps_id" --output json | jq -r .LockToken)"
w delete-regex-pattern-set --scope REGIONAL --name probe-regex --id "$rps_id" --lock-token "$rps_lock"
w delete-ip-set --scope REGIONAL --name probe-ips --id "$ips_id" --lock-token "$(lock_ipset)"
w list-web-acls --scope REGIONAL --query 'WebACLs'
w list-ip-sets --scope REGIONAL --query 'IPSets'
check "everything gone; a web ACL deleted while logging is on, or associated, is refused on AWS"
```

## Plan

### Operations

- **Core:** ListWebACLs, GetWebACL, CreateWebACL, UpdateWebACL, DeleteWebACL (as now);
  ListIPSets, CreateIPSet, UpdateIPSet, DeleteIPSet.
- **Common:** UpdateWebACL to switch one rule's action or override, and to move a rule;
  GetWebACL's JSON; UpdateIPSet with one address added or removed.
- **Left out:** rule groups and regex pattern sets as pages, CheckCapacity before save, pickers
  for associations, Cognito's and CloudFront's "protected by" (next iteration); logging's
  latest events (the CloudWatch Logs console reads the group).

### Workflows

- Test a rule without locking yourself out: switch it to Count on its row (a group rule's
  override to Count), trigger, read the samples, switch back.
- Reorder rules: move one earlier or later; the console renumbers every priority.
- Read the web ACL as a stack would write it: its JSON, to copy.
- Block this machine: add 127.0.0.1/32 (or ::1/128) to an IP set in one click; remove one
  address from a set.

### Layouts

A. **Keep the pages, extended in place (recommended).** The rules table gains an action switch
   and move buttons, a JSON panel beside Add rule; IP sets gain per-address remove and "Add this
   machine".

B. **A rule page** for each rule with its own Count switch. More routes for what is one select.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term;
`@aws-sdk/client-wafv2` was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/waf/rule-order.ts`: a rule's action switch (Allow, Block, Count; or a group rule's
  override, Count or the group's own) and moving a rule with every priority renumbered.
- `api/waf`: UpdateWebACL to set one rule's action and to move a rule; the web ACL's JSON.
- `rules-section.tsx`: the action switch on each row, Run earlier and Run later buttons, a JSON
  panel with copy. `ip-sets-page.tsx`: remove one address, Add this machine.
- Tests: `test/waf-rule-order.test.ts`. Smoke: add this machine to the IP set, switch the rule to
  Count, read the JSON.

Left for the next iteration:

- Rule groups and regex pattern sets as pages; association pickers; "protected by" on Cognito
  and CloudFront; the log group's latest events.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
