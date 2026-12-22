# Route 53 console (`route53`)

Status: done (iteration 2)
Release: 1.0.1325 (researched and probed on 1.0.1296) · Category: Networking & Content Delivery ·
Custom console: Hosted zones (`/route53`: name, visibility, record count, comment; create a
public zone, delete one) and a hosted zone's page (`/route53/$zone`: details and name servers
with copy buttons; records with a filter, add, edit and delete for plain records of nine types,
delete several or empty the zone, a test per row, import and export as BIND lines; and a DNS
lookup through `TestDNSAnswer`)

## Research

### Model

83 operations, all 83 implemented (REST-XML, API 2013-04-01). The model binds no model
resources. Hosted zones are addressed by an ID that Route 53 returns as `/hostedzone/<id>` and
takes bare; changes by `/change/<id>`. Nothing a console wants is not implemented.

The nouns that matter for a console:

- HostedZone: `CreateHostedZone` (a `CallerReference` that refuses repeats, `HostedZoneConfig`
  with `Comment`, `PrivateZone` and `HostedZoneTier`, a `VPC` for a private zone, a reusable
  `DelegationSetId`), `GetHostedZone` (the zone, its `DelegationSet` of name servers, and the
  `VPCs` of a private zone), `ListHostedZones` (paginated), `ListHostedZonesByName`,
  `DeleteHostedZone`, `UpdateHostedZoneComment`, `GetHostedZoneCount`. A zone's output also
  carries `ResourceRecordSetCount`, `LinkedService` and `Features`.
- ResourceRecordSet: `ListResourceRecordSets` (paged by `StartRecordName`,
  `StartRecordType` and `StartRecordIdentifier`, not by token) and `ChangeResourceRecordSets`
  (one batch of `CREATE`, `UPSERT` and `DELETE`, all or nothing, returning a `ChangeInfo`
  whose `Status` is `PENDING` or `INSYNC`). A record set has a name, one of 17 types (SOA, A,
  TXT, NS, CNAME, MX, NAPTR, PTR, SRV, SPF, AAAA, CAA, DS, TLSA, SSHFP, SVCB, HTTPS), a TTL and
  values, or an `AliasTarget` (DNS name, the target's hosted zone ID, `EvaluateTargetHealth`)
  instead; and for a routing policy a `SetIdentifier` with one of `Weight`, `Region`,
  `GeoLocation`, `Failover`, `MultiValueAnswer`, `CidrRoutingConfig`,
  `GeoProximityLocation`, plus an optional `HealthCheckId`. A `DELETE` must repeat the record
  exactly.
- Change: `GetChange`, the status of one batch.
- DNSAnswer: `TestDNSAnswer`, what Route 53's name servers answer for a name and type (record
  data, response code, protocol), optionally as from a resolver or client subnet.
- Change history (newer than the rest; on AWS only for zones on the `ADVANCED` tier):
  `ListHostedZoneChangeBatches` (each batch's ID, operation, time, submitter, request ID,
  comment and change count), `GetHostedZoneChangeBatch` (one batch with every change),
  `ListResourceRecordSetChanges` (the changes to one name and type), and
  `UpdateHostedZoneTier`, `UpdateHostedZoneFeatures` to reach them.
- ResourceRecordSetProtection: `Create…`, `Delete…`, `ListResourceRecordSetProtections`: a
  name and type that `ChangeResourceRecordSets` then refuses to change.
- HealthCheck: `CreateHealthCheck`, `GetHealthCheck`, `ListHealthChecks`, `UpdateHealthCheck`,
  `DeleteHealthCheck`, `GetHealthCheckStatus` (observations per checker region),
  `GetHealthCheckLastFailureReason`, `GetHealthCheckCount`; and health check sources for
  private endpoints (`…HealthCheckSource`, `ListHealthChecksBySource`).
- TagsForResource: `ChangeTagsForResource`, `ListTagsForResource`, `ListTagsForResources`,
  for hosted zones and health checks.
- VPC: `AssociateVPCWithHostedZone`, `DisassociateVPCFromHostedZone`, `ListHostedZonesByVPC`,
  and cross-account authorizations.
- Rarer nouns: DNSSEC (`EnableHostedZoneDNSSEC`, `GetDNSSEC`, key-signing keys), query
  logging configs (to CloudWatch Logs), reusable delegation sets, traffic policies and their
  instances, CIDR collections, geolocations, limits, checker IP ranges.

Resource types: `AWS::Route53::HostedZone`, `AWS::Route53::RecordSet`,
`AWS::Route53::RecordSetGroup`, `AWS::Route53::HealthCheck`, `AWS::Route53::DelegationSet`,
`AWS::Route53::CidrCollection` and `AWS::Route53::TrafficPolicy` are created;
`AWS::Route53::KeySigningKey` is not created. `AWS::Route53::DNSSEC` isn't among the
release's resource types at all.

### Console before iteration 2

Two pages, from `src/frontend/src/features/route53/` and `src/frontend/src/api/route53/`
(the left panel's one page is "Hosted zones"):

- **Hosted zones** (`/route53`): a table of name (a link to the zone), Public or Private,
  record count and comment, from `ListHostedZones` (all pages, sorted by name). Create hosted
  zone: a domain name and an optional comment, always public; the dialog says a private zone
  needs a VPC, "which this instance doesn't have". Delete per row, confirmed; when the zone
  holds more than its apex SOA and NS, a switch deletes those records first, in one batch
  (`ListResourceRecordSets`, then `ChangeResourceRecordSets` with `DELETE`s, then
  `DeleteHostedZone`).
- **A hosted zone** (`/route53/$zone`, by bare ID, from `GetHostedZone`): the name and a
  Public or Private badge, Delete, then three sections down one page:
  - Details: ID, comment, record count, name servers.
  - Records: every record (all pages) as name (decoded, so `\052` shows as `*`), type, TTL and
    values; an alias shows an "Alias" badge and its DNS name; a record with a routing policy
    shows its set ID. Add record: a name relative to the zone (empty or `@` for the apex), one
    of nine types (A, AAAA, CNAME, TXT, MX, NS, SRV, CAA, PTR), a TTL (300 by default) and
    values one per line, TXT values quoted for the person; it writes with `UPSERT`, so it
    replaces a record with the same name and type. Edit keeps the name and type. Delete
    repeats the record exactly as listed. The apex SOA and NS, alias records and records with
    a routing policy are shown but can't be edited or deleted.
  - Test a record: a name and one of the same nine types, answered by `TestDNSAnswer`
    (name server, protocol, record data, response code).

The ACM and SES consoles write into it: their "Add the records to Route 53" buttons put
validation CNAMEs and DKIM records into the zone that answers for the name.

What's missing or awkward, against the use cases below:

- **Finding a record:** no search or filter by name, type or value. A stack, ACM and SES
  together leave many records, and the page lists them all in Route 53's order.
- **Records the person didn't type:** aliases (CloudFront, API Gateway, a load balancer, another
  record) and routing policy records (weighted, failover, multivalue) can't be created,
  edited or deleted, and the table hides most of what they hold: an alias's target hosted
  zone ID and `EvaluateTargetHealth`, a record's weight, failover role or health check. Eight
  of the 17 types (HTTPS, SVCB, NAPTR, SPF, DS, TLSA, SSHFP, and SOA's values) aren't offered.
- **Seeding and resetting in bulk:** records go in one at a time; there's no paste or import
  of a zone file, no export, no choosing several records to delete, no "empty the zone"
  except as part of deleting it.
- **Watching changes:** no change status and no change history, so the person can't see which
  call (their code, a stack, ACM) wrote a record, or when.
- **Private zones:** the create dialog's reason is out of date: the VPC console now creates
  VPCs on the instance, so a private zone with a VPC picker is possible. (The dialog's text was
  corrected after iteration 2: it now points to the generic console for a private zone.)
- **Small things:** no copy buttons for the zone ID (CDK's `fromHostedZoneAttributes` and
  environment variables want it), the name servers or a record's name; no comment edit; no
  tags; no health checks at all; the lookup sits at the bottom of a long page, away from the
  record it tests, and offers only nine types.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| ChangeResourceRecordSets | 480 | 2,144 |
| ListResourceRecordSets | 354 | 1,520 |
| ListHostedZones | 216 | 1,068 |
| CreateHostedZone | 163 | 1,756 (moto's and other test setups) |
| GetHostedZone | 161 | |
| ListHostedZonesByName | 156 | 490 |
| DeleteHostedZone | 99 | |
| GetChange | 96 | |
| CreateHealthCheck | 60 | |
| ListHealthChecks | 57 | |
| AssociateVPCWithHostedZone | 51 | |
| ChangeTagsForResource | 44 | |
| GetHealthCheckStatus | 42 | |
| UpdateHostedZoneComment | 42 | |
| CreateQueryLoggingConfig | 39 | |
| TestDNSAnswer | 30 | |
| ListTagsForResource | 5,000 (every SDK client has a command of that name) | |

Counts are GitHub's estimates, with forks, vendored code and tests. Route 53's counts are two
orders of magnitude below S3's or SQS's: most people reach it through CloudFormation and the
CDK, not the SDK.

- **AWS's SDK examples** (the code library's actions page; the `awsdocs/aws-doc-sdk-examples`
  repository itself wasn't reachable from this session): ChangeResourceRecordSets,
  CreateHostedZone, DeleteHostedZone, GetHostedZone, ListHostedZones, ListHostedZonesByName,
  ListQueryLoggingConfigs; "only the most commonly used actions". No basics scenario.
  [route-53_code_examples_actions](https://docs.aws.amazon.com/code-library/latest/ug/route-53_code_examples_actions.md)
- **The CDK** (the `aws_route53` readme; which resource type each construct makes is from
  general knowledge, unverified): `HostedZone` and `PublicHostedZone` make an
  `AWS::Route53::HostedZone`, `PrivateHostedZone` one with VPCs; `ARecord`, `AaaaRecord`,
  `CnameRecord`, `TxtRecord`, `MxRecord`, `SrvRecord`, `CaaRecord`, `NsRecord`, `DsRecord`,
  `HttpsRecord`, `SvcbRecord` and `RecordSet` make an `AWS::Route53::RecordSet`;
  `RecordTarget.fromAlias` (with `aws_route53_targets`: CloudFront, API Gateway, load
  balancers, S3 websites) sets `AliasTarget`; `weight`, `geoLocation`, `region`, `failover`,
  `multiValueAnswer` and `setIdentifier` set routing policy members; `HealthCheck` makes an
  `AWS::Route53::HealthCheck`. Custom stack resources: `CrossAccountZoneDelegationRecord`, and
  `deleteExisting` on a record. `enableDnssec()` makes a key-signing key (not created) and an
  `AWS::Route53::DNSSEC` (not recognised). `HostedZone.fromLookup` calls Route 53 at synth
  time, which AWS Emulator UI never runs. ACM's `CertificateValidation.fromDns(zone)` puts validation
  CNAMEs in the zone (unverified).
  [aws_route53 readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_route53-readme.html)

Tiers:

- **Core:** ListHostedZones, GetHostedZone, CreateHostedZone, DeleteHostedZone,
  ListResourceRecordSets, ChangeResourceRecordSets. The top of every count, every SDK example,
  and what the CDK deploys.
- **Common:** TestDNSAnswer (low count, but the one way to check what a name resolves to here);
  GetChange (96; scripts wait for `INSYNC`); ListHostedZonesByName (finding a zone for a
  name); alias and routing policy records through ChangeResourceRecordSets (the CDK's targets
  and props); health checks (CreateHealthCheck, ListHealthChecks, GetHealthCheckStatus,
  GetHealthCheckLastFailureReason; failover records use them); tags and
  UpdateHostedZoneComment (cheap); private zones with AssociateVPCWithHostedZone (51); change
  history (ListHostedZoneChangeBatches, GetHostedZoneChangeBatch,
  ListResourceRecordSetChanges): new, so no counts, but it answers "who wrote this record".
- **Rare or production-only:** DNSSEC and key-signing keys (the key-signing key isn't created,
  and nothing resolves through DNSSEC locally), query logging (logs real DNS queries), reusable
  delegation sets, traffic policies (AWS's own console calls them Traffic Flow, a visual
  editor), CIDR collections, geolocation lists, health check sources, record protections and
  zone features (production guardrails), cross-account VPC authorizations, limits and counts,
  checker IP ranges. They stay reachable from the generic console.

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack or their code put in a zone: find a record by name, type or value (the
   stack's A and CNAME records, aliases to CloudFront or API Gateway, ACM's validation CNAMEs,
   SES's DKIM records) and read all of it, routing policy and alias target included.
2. Check how a name resolves: what the instance answers for a name and type, for a wildcard, an
   alias, a weighted or failover pair, or a name that doesn't exist.
3. Seed test data: create a zone and several records at once, often pasted from a zone file or
   another project, including aliases to targets on the instance.
4. Reset state: delete chosen records, empty a zone, or delete zones a deleted stack or a test
   left behind.
5. Watch what changed: which batch wrote or deleted a record, when, and through which call,
   after a deployment, an ACM request or a test run.
6. Hand a zone to other code: copy its ID for a CDK `fromHostedZoneAttributes` or an
   environment variable, its name servers, or a record's full name.
7. Check health checks a stack created, their configuration and status, and the failover
   records that use them.
8. Create a private zone for a VPC made in the VPC console, to test names inside it.
9. Edit a zone's comment and tags.

### How AWS presents it

Researched 2026-12-18 from the Route 53 developer guide; items marked (unverified) come from
general knowledge of the console, not from a page read.

- **Hosted zones:** a list with a search bar; up to 2,000 zones it filters by any property, more
  than that by exact domain name, all properties and type. Columns (unverified): domain name,
  type, created by, record count, description, hosted zone ID.
  [ListInfoOnHostedZone](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/ListInfoOnHostedZone.html)
- **A zone's records:** a Records table with three search modes (automatic, full, fast; a
  gear icon). Full mode, up to 2,000 records, searches values ("an IP address beginning with
  192.0") and filters by record type, alias (`Yes`) and routing policy (`WEIGHTED`). Fast mode
  searches names only, with a wildcard on the third label.
  [resource-record-sets-listing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-listing.html)
- **Create record:** choose a routing policy (simple, failover, geolocation, geoproximity,
  latency, IP-based, multivalue answer, weighted, AZ affinity) and values, then "Create
  records"; several records go in one pass. Propagation "generally" takes up to 60 seconds,
  and `GetChange` is "the only way to verify" it. A quick-create form beside a wizard, and an
  alias toggle with a target picker by service (unverified).
  [RRSchanges_console](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/RRSchanges_console.html)
- **Import zone file:** on the zone, paste a BIND zone file; up to 1,000 records; `$ORIGIN` and
  `$TTL` work, `$GENERATE` and `$INCLUDE` fail; the SOA and apex NS are ignored; a record that
  already exists fails the whole import. "Route 53 doesn't support exporting records to a zone
  file."
  [resource-record-sets-creating-import](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-creating-import.html)
- **Hosted zone details and features:** each feature's status shows in the zone's details;
  "Edit features" turns optional ones on or off. Features: Change History, Change Guardrails
  (NS checks always on; an active-record check refuses deleting a record still queried), Public
  DNS Fallback, Accelerated Recovery; tiers `STANDARD` and `ADVANCED`.
  [hosted-zone-features](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zone-features.html)
- **Change History tab** (`ADVANCED` zones): change batches newest first, kept 365 days,
  filtered by a time range or by a record's name and type (then one row per change);
  choosing a batch opens a panel with each change, its action and its values. An `UPSERT`
  shows only the new value.
  [hosted-zone-change-history](https://docs.amazonaws.cn/Route53/latest/DeveloperGuide/hosted-zone-change-history.html)
- **Health checks:** a list whose Status column says healthy or unhealthy (or that no status is
  available yet); a health check's bottom pane has a Health checkers tab (checker IP, last
  checked, status or last failure reason). Monitoring, alarms, latency and tags tabs
  (unverified).
  [health-checks-view-status](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/health-checks-view-status.html)
- **Test record** on a zone, answered by `TestDNSAnswer`, and DNSSEC signing and tags tabs
  (unverified).

### How others present it

- **Google Cloud DNS console:** a zone's details page lists its record sets. "Add standard"
  takes a DNS name relative to the zone (blank for the apex, the trailing dot added), a type, a
  TTL with a unit, type-specific fields and "Add item" for more values. Several record sets
  are deleted at once with checkboxes and "Delete record sets", and the docs suggest exporting
  first. The apex NS and SOA stay until the zone goes. Transactions, import and export (BIND or
  YAML) are gcloud only. Worth taking: checkboxes and delete several; one field per value.
  [records](https://docs.cloud.google.com/dns/docs/records)
- **Azure DNS (portal):** a zone's Recordsets page; an edit icon per record set, where records
  are added or removed by filling or clearing fields; delete asks to check the name. Up to 20
  records a set; removing the last record leaves an empty set. The apex SOA's parameters can
  be edited, and name servers added to the apex NS, but neither deleted. Worth taking: the
  rule for what the apex records allow, said in the form.
  [dns-operations-recordsets-portal](https://learn.microsoft.com/en-us/AZURE/dns/dns-operations-recordsets-portal)
- **LocalStack:** its DNS server answers for Route 53 names (`dig @localhost
  test.example.com`), so an app resolves them for real; its resource browser creates, views
  and deletes zones, and creates, edits and deletes records. It implements 37 of 71 operations,
  without `TestDNSAnswer`. Worth taking: show whether the instance serves real DNS, if the
  probe finds it does.
  [route53](https://docs.localstack.cloud/aws/services/route53/)
- **cli53 (command line):** exports a zone as a BIND file (for backups), imports one with
  `--dry-run`, `--replace` or `--upsert`, creates records in BIND syntax
  (`'www 60 A 192.168.0.1'`), and extends it for aliases (`AWS ALIAS A <dns-name> <zone-id>
  false`, `$self` for the same zone) and routing policies. Worth taking: BIND lines as the
  quickest way to type, paste and copy records; a dry run before an import.
  [cli53](https://github.com/barnybug/cli53)

Not confirmed from docs: Google's and Azure's list columns, Azure's alias record UI,
LocalStack's record form.

Ideas ranked for a person running the emulator locally:

1. Filter the records by name, type and value, with alias and routing policy as filters (AWS's
   full mode); the console already loads every record, so this costs no call.
2. Show each record whole: an alias's target with the service it points at (from the target's
   hosted zone ID: CloudFront, API Gateway, a load balancer, S3, the same zone), and routing
   members (weight, failover role, health check); create, edit and delete aliases and routing
   records too, which a stack and the CDK make and the person can't touch today.
3. Paste records as BIND lines or a zone file, previewed as the change batch before it applies
   (AWS's import, cli53's dry run); export the zone as BIND, which AWS can't, to keep as a
   fixture or compare after a deployment.
4. A change history tab: batches newest first, filtered by a record, each opening its changes
   (AWS's `ADVANCED` tab), if the probe shows the release keeps history.
5. Choose several records and delete them; empty a zone without deleting it (Google, AWS).
6. Test a record from its row, next to the table, with every type (AWS's test, moved closer).
7. Copy buttons for the zone ID, name servers and a record's full name.
8. A health checks page: configuration, status, last failure reason, and the records that use
   each one (AWS).
9. Private zones with a VPC chosen from the instance's VPCs; comment and tags in place.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **Zones:** CreateHostedZone returns `/hostedzone/` IDs, ChangeInfo and four name servers; a
  repeated CallerReference is refused; the apex SOA and NS are there, the count includes them.
  DeleteHostedZone refuses a zone with records (`HostedZoneNotEmpty`).
- **Changes:** CREATE, UPSERT and DELETE across A, AAAA, CNAME, TXT, MX, SRV, CAA, HTTPS and a
  wildcard; batches are all or nothing; GetChange moves PENDING to INSYNC within 2 seconds.
  AWS's validation is there: an existing record, a CNAME beside another type or at the apex, a
  bad IP, and a DELETE whose TTL or values differ are refused with `InvalidChangeBatch`.
- **Listing:** sorted by reversed labels then type, the wildcard as `\052`, paging by
  StartRecordName and Type.
- **Aliases** (to a record in the zone, to a CloudFront distribution) and **routing policies**
  (weighted, failover with a health check, multivalue) are accepted and listed whole.
- **TestDNSAnswer** answers as DNS would: a value, a CNAME's target, a wildcard match, one
  weighted value, `NXDOMAIN` for a missing name, `NOERROR` with no data for a wrong type.
- **Health checks** round-trip (create, get, update, status, tags); their status never comes
  from a real checker here. Private zones with a VPC, query logging and tags on zones work.
- Change history and record protections aren't in awscli 2.36.31: not tried.

What the probe should look for, from the model and AWS's docs:

- `CreateHostedZone`: the ID's `/hostedzone/` prefix, four name servers in the
  `DelegationSet` matching the apex NS record, `ChangeInfo.Status`, and a repeated
  `CallerReference` refused (`HostedZoneAlreadyExists`).
- `ChangeInfo` and `GetChange`: whether a change ever says `PENDING`, or is `INSYNC` at once;
  a console that polls `GetChange` needs to know.
- `ListResourceRecordSets`: Route 53's order (by name with labels reversed, then type), a
  wildcard written as `\052`, paging by `NextRecordName` and `NextRecordType` at `MaxItems`,
  and `ResourceRecordSetCount` following changes (the delete dialog relies on it).
- `ChangeResourceRecordSets` validation as AWS documents it: a batch is all or nothing; `CREATE`
  of an existing record, a CNAME beside another type or at the apex, and a malformed value are
  refused with `InvalidChangeBatch`; `DELETE` must match the record exactly, TTL included.
  The types beyond the console's nine (HTTPS, SVCB, NAPTR, DS, TLSA, SSHFP) are accepted.
- Alias records: to a record in the same zone and to a CloudFront hosted zone ID
  (`Z2FDTNDATAQYW2`); whether an alias to a missing target is refused, and what
  `TestDNSAnswer` answers for it.
- Routing policies: weighted, failover with a health check, multivalue; what comes back, and
  what `TestDNSAnswer` answers for each.
- `TestDNSAnswer`: `NXDOMAIN` for a missing name, `NOERROR` with no data for a missing type,
  wildcards, CNAMEs.
- Whether the instance answers real DNS queries (`dig` on its port, or on 53); unverified,
  and worth a line in the console if it does.
- Health checks: create, get, list, update, and whether `GetHealthCheckStatus` returns any
  observations, and whether they ever change, with no real checkers.
- Tags on a zone and a health check; `UpdateHostedZoneComment`.
- Change history: whether `GetHostedZone` returns `Features` and the tier, whether
  `UpdateHostedZoneTier` to `ADVANCED` works, and whether `ListHostedZoneChangeBatches`,
  `GetHostedZoneChangeBatch` and `ListResourceRecordSetChanges` return the batches, newest
  first, with `Operation` and `SubmittedBy` filled, and whether batches from before the tier
  change appear. These are new and the likeliest to be thin.
- Record protections: whether a protected name and type then refuse `UPSERT`.
- Private zones: `CreateHostedZone` with a VPC from EC2's `CreateVpc`, `VPCs` in
  `GetHostedZone`, `ListHostedZonesByVPC`, associate and disassociate.
- Query logging to a CloudWatch Logs group, and whether a lookup writes anything.
- `DeleteHostedZone` with records (`HostedZoneNotEmpty`), then after one `DELETE` batch of
  everything but the apex SOA and NS; `NoSuchHostedZone` afterwards.
- If the dev shell's aws CLI is older than the model, the newest operations (change history,
  protections, tiers) answer "Invalid choice"; call them through the generic console instead.

The probe script, to run (then run again on a new release):

```sh
#!/usr/bin/env bash
# Probes Route 53 on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-route53.sh
set -uo pipefail

zone=probe.example.com
tmp="$(mktemp -d)"
r53() { aws route53 "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
# One change batch from JSON on stdin; prints the ChangeInfo.
change() {
  cat >"$tmp/batch.json"
  r53 change-resource-record-sets --hosted-zone-id "$zid" --change-batch "file://$tmp/batch.json"
}

step "CreateHostedZone: Location, ChangeInfo, DelegationSet with four name servers"
created="$(aws route53 create-hosted-zone --name "$zone" --caller-reference "probe-$RANDOM" \
  --hosted-zone-config Comment=probe --output json 2>&1)"
echo "$created"
zid="$(echo "$created" | jq -r '.HostedZone.Id' | sed 's|^/hostedzone/||')"
check "Id starts /hostedzone/; ChangeInfo.Status PENDING or INSYNC; 4 name servers"

step "CreateHostedZone again with the same CallerReference (AWS: HostedZoneAlreadyExists)"
ref="probe-fixed"
r53 create-hosted-zone --name other.example.com --caller-reference "$ref" >/dev/null
r53 create-hosted-zone --name other.example.com --caller-reference "$ref"
check "AWS refuses a repeated CallerReference"

step "GetHostedZone: Config, ResourceRecordSetCount 2, Features (tier, change history)"
r53 get-hosted-zone --id "$zid"
check "Features present? HostedZoneTier in Config? ResourceRecordSetCount is 2"

step "ListHostedZones and ListHostedZonesByName (DNS name order), GetHostedZoneCount"
r53 list-hosted-zones --query 'HostedZones[].[Id,Name,ResourceRecordSetCount,Config.PrivateZone]'
r53 list-hosted-zones-by-name --dns-name "$zone" --max-items 1
r53 get-hosted-zone-count

step "ListResourceRecordSets: the apex SOA and NS"
r53 list-resource-record-sets --hosted-zone-id "$zid"
check "SOA and NS at the apex; NS values match the DelegationSet"

step "ChangeResourceRecordSets: CREATE A, AAAA, CNAME, TXT, MX, SRV, CAA, wildcard, HTTPS"
change <<JSON
{"Comment": "probe seed", "Changes": [
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "www.$zone", "Type": "A", "TTL": 300,
  "ResourceRecords": [{"Value": "192.0.2.10"}, {"Value": "192.0.2.11"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "www.$zone", "Type": "AAAA", "TTL": 300,
  "ResourceRecords": [{"Value": "2001:db8::10"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "api.$zone", "Type": "CNAME", "TTL": 60,
  "ResourceRecords": [{"Value": "www.$zone"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "$zone", "Type": "TXT", "TTL": 300,
  "ResourceRecords": [{"Value": "\"v=spf1 -all\""}, {"Value": "\"hello world\""}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "$zone", "Type": "MX", "TTL": 300,
  "ResourceRecords": [{"Value": "10 mail.$zone"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "_sip._tcp.$zone", "Type": "SRV", "TTL": 300,
  "ResourceRecords": [{"Value": "10 5 5060 sip.$zone"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "$zone", "Type": "CAA", "TTL": 300,
  "ResourceRecords": [{"Value": "0 issue \"amazon.com\""}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "*.dev.$zone", "Type": "A", "TTL": 300,
  "ResourceRecords": [{"Value": "192.0.2.20"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "svc.$zone", "Type": "HTTPS", "TTL": 300,
  "ResourceRecords": [{"Value": "1 . alpn=\"h2\""}]}}
]}
JSON
check "ChangeInfo.Status PENDING or INSYNC; the batch is atomic"

step "GetChange: PENDING moves to INSYNC (AWS: within about 60 s)"
cid="$(change <<JSON | jq -r '.ChangeInfo.Id' | sed 's|^/change/||'
{"Changes": [{"Action": "UPSERT", "ResourceRecordSet": {"Name": "t.$zone", "Type": "A",
  "TTL": 60, "ResourceRecords": [{"Value": "192.0.2.1"}]}}]}
JSON
)"
r53 get-change --id "$cid"
sleep 2
r53 get-change --id "$cid"
check "Status after 2 s; does it ever say PENDING?"

step "ListResourceRecordSets: order, the wildcard's \\052, the count in GetHostedZone"
r53 list-resource-record-sets --hosted-zone-id "$zid" --query 'ResourceRecordSets[].[Name,Type,TTL]'
r53 get-hosted-zone --id "$zid" --query 'HostedZone.ResourceRecordSetCount'
check "Sorted by reversed labels, then type; *.dev shows as \\052.dev; count includes SOA and NS"

step "ListResourceRecordSets paging: MaxItems 2, then StartRecordName and Type"
page="$(aws route53 list-resource-record-sets --hosted-zone-id "$zid" --max-items 2 \
  --no-paginate --output json)"
echo "$page" | jq '{names:[.ResourceRecordSets[].Name],IsTruncated,NextRecordName,NextRecordType}'
nn="$(echo "$page" | jq -r .NextRecordName)"; nt="$(echo "$page" | jq -r .NextRecordType)"
[ "$nn" != null ] && r53 list-resource-record-sets --hosted-zone-id "$zid" \
  --start-record-name "$nn" --start-record-type "$nt" --max-items 2 --no-paginate \
  --query '{names:ResourceRecordSets[].Name,IsTruncated:IsTruncated}' ||
  check "no NextRecordName at MaxItems 2"

step "CREATE a record that exists (AWS: InvalidChangeBatch, nothing applied)"
change <<JSON
{"Changes": [
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "new.$zone", "Type": "A", "TTL": 60,
  "ResourceRecords": [{"Value": "192.0.2.30"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "www.$zone", "Type": "A", "TTL": 300,
  "ResourceRecords": [{"Value": "192.0.2.99"}]}}
]}
JSON
r53 list-resource-record-sets --hosted-zone-id "$zid" --start-record-name "new.$zone" \
  --start-record-type A --max-items 1 --query 'ResourceRecordSets[].Name'
check "InvalidChangeBatch; new.$zone must not exist (the batch is all or nothing)"

step "Validation AWS documents: CNAME beside another type; CNAME at the apex; bad IP"
change <<JSON
{"Changes": [{"Action": "CREATE", "ResourceRecordSet": {"Name": "www.$zone", "Type": "CNAME",
  "TTL": 60, "ResourceRecords": [{"Value": "x.$zone"}]}}]}
JSON
change <<JSON
{"Changes": [{"Action": "CREATE", "ResourceRecordSet": {"Name": "$zone", "Type": "CNAME",
  "TTL": 60, "ResourceRecords": [{"Value": "x.$zone"}]}}]}
JSON
change <<JSON
{"Changes": [{"Action": "CREATE", "ResourceRecordSet": {"Name": "bad.$zone", "Type": "A",
  "TTL": 60, "ResourceRecords": [{"Value": "not-an-ip"}]}}]}
JSON
check "AWS refuses all three with InvalidChangeBatch"

step "UPSERT changes the values and TTL"
change <<JSON
{"Changes": [{"Action": "UPSERT", "ResourceRecordSet": {"Name": "www.$zone", "Type": "A",
  "TTL": 120, "ResourceRecords": [{"Value": "192.0.2.12"}]}}]}
JSON
r53 list-resource-record-sets --hosted-zone-id "$zid" --start-record-name "www.$zone" \
  --start-record-type A --max-items 1 --query 'ResourceRecordSets[0]'

step "DELETE with a wrong TTL (AWS: InvalidChangeBatch, values must match exactly)"
change <<JSON
{"Changes": [{"Action": "DELETE", "ResourceRecordSet": {"Name": "www.$zone", "Type": "A",
  "TTL": 300, "ResourceRecords": [{"Value": "192.0.2.12"}]}}]}
JSON
check "AWS: the record must match exactly"

step "Alias records: to a record in the same zone, and to a CloudFront distribution"
change <<JSON
{"Changes": [
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "alias.$zone", "Type": "A", "AliasTarget": {
  "HostedZoneId": "$zid", "DNSName": "www.$zone", "EvaluateTargetHealth": false}}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "cdn.$zone", "Type": "A", "AliasTarget": {
  "HostedZoneId": "Z2FDTNDATAQYW2", "DNSName": "d111111abcdef8.cloudfront.net",
  "EvaluateTargetHealth": false}}}
]}
JSON
r53 list-resource-record-sets --hosted-zone-id "$zid" --query \
  "ResourceRecordSets[?AliasTarget].[Name,Type,AliasTarget.DNSName,AliasTarget.HostedZoneId]"
check "Alias to a missing record or an unknown target: refused or accepted?"

step "Routing policies: weighted pair, failover pair with a health check, multivalue"
hc="$(aws route53 create-health-check --caller-reference "hc-$RANDOM" --output json \
  --health-check-config 'Type=HTTP,IPAddress=192.0.2.40,Port=80,ResourcePath=/health,'\
'RequestInterval=30,FailureThreshold=3' \
  2>&1)"
echo "$hc"
hcid="$(echo "$hc" | jq -r '.HealthCheck.Id')"
change <<JSON
{"Changes": [
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "w.$zone", "Type": "A", "TTL": 60,
  "SetIdentifier": "blue", "Weight": 90, "ResourceRecords": [{"Value": "192.0.2.41"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "w.$zone", "Type": "A", "TTL": 60,
  "SetIdentifier": "green", "Weight": 10, "ResourceRecords": [{"Value": "192.0.2.42"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "f.$zone", "Type": "A", "TTL": 60,
  "SetIdentifier": "primary", "Failover": "PRIMARY", "HealthCheckId": "$hcid",
  "ResourceRecords": [{"Value": "192.0.2.43"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "f.$zone", "Type": "A", "TTL": 60,
  "SetIdentifier": "secondary", "Failover": "SECONDARY",
  "ResourceRecords": [{"Value": "192.0.2.44"}]}},
 {"Action": "CREATE", "ResourceRecordSet": {"Name": "m.$zone", "Type": "A", "TTL": 60,
  "SetIdentifier": "m1", "MultiValueAnswer": true, "ResourceRecords": [{"Value": "192.0.2.45"}]}}
]}
JSON
r53 list-resource-record-sets --hosted-zone-id "$zid" --query \
  "ResourceRecordSets[?SetIdentifier].[Name,SetIdentifier,Weight,Failover,HealthCheckId]"

step "TestDNSAnswer: plain, CNAME, wildcard, weighted, missing name, wrong type"
for q in "www.$zone A" "api.$zone CNAME" "x.dev.$zone A" "w.$zone A" "f.$zone A" \
  "nope.$zone A" "www.$zone MX" "$zone TXT" "alias.$zone A"; do
  set -- $q
  echo "-- $1 $2"
  r53 test-dns-answer --hosted-zone-id "$zid" --record-name "$1" --record-type "$2" \
    --query '{RecordData:RecordData,ResponseCode:ResponseCode,Protocol:Protocol}'
done
check "AWS: NXDOMAIN for a missing name, NOERROR with no data for a wrong type; the wildcard"
check "answers x.dev; a weighted name answers one value; alias answers the target's addresses"

step "Is the zone served as real DNS on the instance's port or 53? (unverified)"
if command -v dig >/dev/null; then
  port="${EMULATOR_ENDPOINT##*:}"
  dig +time=2 +tries=1 @127.0.0.1 -p "$port" "www.$zone" A || true
  dig +time=2 +tries=1 @127.0.0.1 "www.$zone" A || true
else
  check "dig not installed; skipped"
fi

step "Health checks: Get, List, GetHealthCheckStatus, LastFailureReason, Update, count"
r53 get-health-check --health-check-id "$hcid"
r53 list-health-checks \
  --query 'HealthChecks[].[Id,HealthCheckConfig.Type,HealthCheckConfig.IPAddress]'
r53 get-health-check-status --health-check-id "$hcid"
r53 get-health-check-last-failure-reason --health-check-id "$hcid"
r53 update-health-check --health-check-id "$hcid" --failure-threshold 2 --inverted
r53 get-health-check-count
check "Status observations: are there any, and do they ever change (no real checkers here)?"

step "Tags on a zone and a health check: ChangeTagsForResource, ListTagsForResource(s)"
r53 change-tags-for-resource --resource-type hostedzone --resource-id "$zid" \
  --add-tags Key=env,Value=dev Key=team,Value=probe
r53 change-tags-for-resource --resource-type healthcheck --resource-id "$hcid" \
  --add-tags Key=env,Value=dev
r53 list-tags-for-resource --resource-type hostedzone --resource-id "$zid"
r53 list-tags-for-resources --resource-type hostedzone --resource-ids "$zid"
r53 change-tags-for-resource --resource-type hostedzone --resource-id "$zid" \
  --remove-tag-keys team
r53 list-tags-for-resource --resource-type hostedzone --resource-id "$zid"

step "UpdateHostedZoneComment"
r53 update-hosted-zone-comment --id "$zid" --comment "probe, edited"
r53 get-hosted-zone --id "$zid" --query 'HostedZone.Config'

step "Change history: tier, ListHostedZoneChangeBatches, GetHostedZoneChangeBatch, per record"
r53 update-hosted-zone-tier --hosted-zone-id "$zid" --hosted-zone-tier ADVANCED
r53 get-hosted-zone --id "$zid" --query 'HostedZone.[Config,Features]'
batches="$(aws route53 list-hosted-zone-change-batches --hosted-zone-id "$zid" --output json 2>&1)"
echo "$batches"
bid="$(echo "$batches" | jq -r '(.ChangeBatchSummaries // [])[0].ChangeId // empty' 2>/dev/null)"
[ -n "$bid" ] && r53 get-hosted-zone-change-batch --hosted-zone-id "$zid" --change-id "$bid"
r53 list-resource-record-set-changes --hosted-zone-id "$zid" --record-name "www.$zone" \
  --record-type A
check "Does history exist at all, and does it include batches made before the tier change?"
check "Newest first; Operation and SubmittedBy filled; UPSERT shows the new value only"

step "Record protection: CreateResourceRecordSetProtections blocks a change to www A"
r53 create-resource-record-set-protections --hosted-zone-id "$zid" \
  --protections "RecordName=www.$zone,RecordType=A"
r53 list-resource-record-set-protections --hosted-zone-id "$zid"
change <<JSON
{"Changes": [{"Action": "UPSERT", "ResourceRecordSet": {"Name": "www.$zone", "Type": "A",
  "TTL": 60, "ResourceRecords": [{"Value": "192.0.2.13"}]}}]}
JSON
check "AWS: InvalidChangeBatch while the protection exists"
r53 delete-resource-record-set-protections --hosted-zone-id "$zid" \
  --protections "RecordName=www.$zone,RecordType=A"

step "Private hosted zone with a VPC (needs EC2's CreateVpc), then ListHostedZonesByVPC"
vpc="$(aws ec2 create-vpc --cidr-block 10.42.0.0/16 --output json 2>&1 |
  jq -r '.Vpc.VpcId // empty')"
if [ -n "$vpc" ]; then
  region="$(aws configure get region || echo us-east-1)"
  priv="$(aws route53 create-hosted-zone --name internal.probe --caller-reference "p-$RANDOM" \
    --vpc "VPCRegion=$region,VPCId=$vpc" --output json 2>&1)"
  echo "$priv" | jq '{Id:.HostedZone.Id,Private:.HostedZone.Config.PrivateZone,VPC:.VPC}'
  pid="$(echo "$priv" | jq -r '.HostedZone.Id' | sed 's|^/hostedzone/||')"
  r53 get-hosted-zone --id "$pid" --query '{VPCs:VPCs,NameServers:DelegationSet}'
  r53 list-hosted-zones-by-vpc --vpc-id "$vpc" --vpc-region "$region"
  vpc2="$(aws ec2 create-vpc --cidr-block 10.43.0.0/16 --output json | jq -r .Vpc.VpcId)"
  r53 associate-vpc-with-hosted-zone --hosted-zone-id "$pid" --vpc "VPCRegion=$region,VPCId=$vpc2"
  r53 disassociate-vpc-from-hosted-zone --hosted-zone-id "$pid" \
    --vpc "VPCRegion=$region,VPCId=$vpc2"
  r53 delete-hosted-zone --id "$pid"
  check "AWS: a private zone has VPCs and no DelegationSet; refuses a missing VPC"
else
  check "ec2 create-vpc failed; private zones not probed"
fi

step "Query logging config (needs a CloudWatch Logs group in us-east-1)"
aws logs create-log-group --log-group-name "/aws/route53/$zone" >/dev/null 2>&1
lg="$(aws logs describe-log-groups --log-group-name-prefix "/aws/route53/$zone" --output json |
  jq -r '.logGroups[0].arn' | sed 's/:\*$//')"
r53 create-query-logging-config --hosted-zone-id "$zid" --cloud-watch-logs-log-group-arn "$lg"
r53 list-query-logging-configs --hosted-zone-id "$zid"
check "Does a TestDNSAnswer then write a log event? (AWS logs real queries only)"

step "DeleteHostedZone while it holds records (AWS: HostedZoneNotEmpty)"
r53 delete-hosted-zone --id "$zid"

step "Empty it: one DELETE batch of every record but the apex SOA and NS, then delete"
aws route53 list-resource-record-sets --hosted-zone-id "$zid" --output json |
  jq --arg apex "$zone." '{Changes: [.ResourceRecordSets[]
    | select(.Name != $apex or (.Type != "SOA" and .Type != "NS"))
    | {Action: "DELETE", ResourceRecordSet: .}]}' >"$tmp/empty.json"
r53 change-resource-record-sets --hosted-zone-id "$zid" --change-batch "file://$tmp/empty.json"
for c in $(aws route53 list-query-logging-configs --hosted-zone-id "$zid" --output json |
  jq -r '.QueryLoggingConfigs[].Id'); do r53 delete-query-logging-config --id "$c"; done
r53 delete-hosted-zone --id "$zid"
r53 delete-health-check --health-check-id "$hcid"
r53 get-hosted-zone --id "$zid"
check "AWS: NoSuchHostedZone after the delete"
for z in $(aws route53 list-hosted-zones --output json | jq -r '.HostedZones[].Id'); do
  r53 delete-hosted-zone --id "$z" >/dev/null
done
r53 list-hosted-zones --query 'HostedZones'
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** ListHostedZones, GetHostedZone, CreateHostedZone, DeleteHostedZone (Hosted zones);
  ListResourceRecordSets, ChangeResourceRecordSets (a zone's records); TestDNSAnswer.
- **Common:** ChangeResourceRecordSets with several changes (delete several, import), aliases.
- **Left out:** routing policy editing (shown, not edited), health checks, private zones with
  VPCs, query logging, change history and record protections (not in the CLI the probe used),
  traffic policies, DNSSEC (rare locally). All stay in the generic console.

### Workflows

- Find a record: filter by name, type or value (no new call).
- See a record whole: an alias's target with the service it points at (from the target's zone
  ID: CloudFront, API Gateway, S3 website, a load balancer, this zone), and routing columns
  (set identifier, weight, failover, health check).
- Add an alias record (A or AAAA) to a CloudFront distribution or a record of this zone.
- Paste BIND lines, see the change batch, apply it; copy the zone as a BIND file.
- Select several records and delete them; empty the zone (every record but SOA and NS).
- Test a record from its row (TestDNSAnswer with its name and type).
- Copy the zone ID, the name servers, a record's name.

### Layouts

A. **Keep the list and the zone's page, extended (recommended).** `/route53` and
   `/route53/$zone` stay (one page in the left panel). The records table gains the filter,
   checkboxes, alias and routing columns, a Test button per row; Import and Export beside Add.

```
Route 53 / probe.example.com   Z0123… [copy]                 [Delete]
Name servers ns-1… [copy]
Records  [filter…] [type ▾]        [Export BIND] [Import] [Delete selected] [Add record]
  ☐ www.probe.example.com  A      192.0.2.12            300   [Test][Edit][Delete]
  ☐ cdn.probe.example.com  A      alias → CloudFront d111….cloudfront.net  [Test]
  ☐ w.probe.example.com    A      192.0.2.41  weight 10 (blue)
```

B. **Tabs** (Records, Test, Details) on the zone's page. Moves the test away from the record it
   tests, the opposite of idea 6.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term; `@aws-sdk/client-route-53`
was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/route53/zone-file.ts`: the zone as BIND lines (aliases as comments), BIND lines read
  back (relative names, `@`, optional TTL and `IN`, values grouped by name and type), the service
  an alias points at (CloudFront, this zone, API Gateway, a load balancer, an S3 website), a
  record's routing policy in words, and the records filter. `recordTypes` moved to `map.ts` so
  plain files can import it under Node.
- `api/route53`: UPSERT and DELETE of several records in one batch.
- `records-table.tsx`: filter by name or value and by type, checkboxes and Delete selected, Empty
  zone (every record but SOA and NS, one batch), alias badges with their service, routing beside
  the set identifier, a Test button per row (TestDNSAnswer, in a toast), copy a record's name,
  Export BIND (to the clipboard) and Import (`import-records-dialog.tsx`, with the change shown
  before it applies). `hosted-zone-page.tsx`: copy the zone ID and name servers.
- Tests: `test/route53-zone-file.test.ts`. Smoke: import a BIND line, filter, test a row, and read
  the exported BIND back from the clipboard.

Left for the next iteration:

- Creating and editing alias and routing records; health checks; private zones with a VPC.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
