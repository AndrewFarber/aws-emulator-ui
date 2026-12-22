# RDS console (`rds`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Database · Custom console: Databases (`/rds/databases`): every DB
instance as a table, created from a dialog (PostgreSQL, MySQL or MariaDB) and deleted per row;
one DB instance on its own page (`/rds/databases/$db`) with Overview (how to connect, with
copy and the managed password filled in on request; details), Snapshots (take, restore to a
new DB instance, delete), Logs (a log file's last 400 lines, followed) and Events (the last day);
modify, stop or start, reboot and delete from its page

## Research

### Model

193 operations, 165 implemented; the model binds no model resources. Every operation a console
for a person running the emulator locally would want is implemented. The 28 not implemented are
newer Aurora features: DB cluster groups (`*DBClusterGroup*`, 15 operations), data groups (7),
branches (`CreateBranch`, `DeleteBranch`, `DescribeBranches`), `ModifyDBRecommendation`,
`ResyncIntegration`, and `DescribeEngineDefaultParameters` with
`DescribeEngineDefaultClusterParameters`. Only the last two touch a console: a parameter group
page can't show an engine's defaults from them, but `DescribeDBParameters` on a group (with
`Source` = `user` for what was changed) covers the same need.

The nouns that matter for a console:

- DB instance: `CreateDBInstance`, `DescribeDBInstances` (filters `db-cluster-id`,
  `db-instance-id`, `engine`, `dbi-resource-id`, `domain`), `ModifyDBInstance` (deferred to the
  maintenance window unless `ApplyImmediately`; `PendingModifiedValues` shows what waits; also
  `MasterUserPassword`, `ManageMasterUserPassword` and `RotateMasterUserPassword`),
  `StopDBInstance`, `StartDBInstance`, `RebootDBInstance`, `DeleteDBInstance`
  (`SkipFinalSnapshot` or `FinalDBSnapshotIdentifier`, `DeleteAutomatedBackups`),
  `DescribeValidDBInstanceModifications`
- DB cluster (Aurora, and Multi-AZ DB clusters): `CreateDBCluster`, `DescribeDBClusters`
  (writer and reader endpoints, `DBClusterMembers` with `IsClusterWriter`,
  `HttpEndpointEnabled`, `MasterUserSecret`), `ModifyDBCluster`, `StopDBCluster`,
  `StartDBCluster`, `RebootDBCluster`, `FailoverDBCluster`, `DeleteDBCluster`, and its
  endpoints (`DescribeDBClusterEndpoints`, custom ones created and deleted)
- Snapshots: `CreateDBSnapshot`, `DescribeDBSnapshots` (manual and automated, by instance or for
  the account, including those of deleted DB instances), `CopyDBSnapshot`, `DeleteDBSnapshot`,
  `RestoreDBInstanceFromDBSnapshot`, `RestoreDBInstanceToPointInTime`; for clusters
  `CreateDBClusterSnapshot`, `DescribeDBClusterSnapshots`, `CopyDBClusterSnapshot`,
  `DeleteDBClusterSnapshot`, `RestoreDBClusterFromSnapshot`, `RestoreDBClusterToPointInTime`;
  `DescribeDBInstanceAutomatedBackups` (what's kept after a DB instance is deleted)
- Configuration that DB instances point at: DB subnet groups (`Create/Describe/Modify/Delete
  DBSubnetGroup`), DB parameter groups and DB cluster parameter groups (create, copy, modify,
  reset, delete, `DescribeDBParameters` and `DescribeDBClusterParameters`), option groups
- Engines: `DescribeDBEngineVersions` (`DefaultOnly`, the parameter group family),
  `DescribeOrderableDBInstanceOptions` (the classes an engine version can run on)
- Watching: `DescribeEvents` (by source type and identifier, up to 14 days),
  `DescribeEventCategories`, event subscriptions to SNS, `DescribeDBLogFiles` and
  `DownloadDBLogFilePortion` (up to 1 MB at a time, paged by `Marker`)
- Tags: `AddTagsToResource`, `ListTagsForResource`, `RemoveTagsFromResource`; also returned as
  `TagList` on a DB instance or cluster
- Read replicas: `CreateDBInstanceReadReplica`, `PromoteReadReplica`
- Proxies: `Create/Describe/Modify/DeleteDBProxy`, its target groups and targets, its endpoints
- Production-only: reserved DB instances (`PurchaseReservedDBInstancesOffering`), capacity
  reservations, blue/green deployments, global clusters, activity streams, exports to S3,
  zero-ETL integrations, custom engine versions, certificates, tenant databases, shard groups,
  recommendations, backup replication across Regions, `DescribeAccountAttributes` (quotas)

Every list operation is paginated with `Marker` and `MaxRecords` (20 to 100).

The **RDS Data API** is a separate service (`rdsdata`, restJson1): 6 operations, 5 implemented.
`ExecuteStatement`, `BatchExecuteStatement` and the three transaction operations are
implemented; `ExecuteSql` (deprecated by AWS) is not. On AWS it runs SQL over HTTPS against an
Aurora DB cluster with its HTTP endpoint enabled (the `EnableHttpEndpoint` operation, or the
member of that name in `CreateDBCluster`), signing in with a Secrets Manager secret. It is the
only way the console could run SQL without a database client of its own (see Ideas).

Resource types: the release's CloudFormation recognises 14 RDS types, and creates all but one:
`DBInstance`, `DBCluster`, `DBClusterEndpoint`, `DBClusterParameterGroup`, `DBParameterGroup`,
`DBSubnetGroup`, `DBProxy`, `DBProxyTargetGroup`, `DBSnapshot`, `ClusterSnapshot`,
`EventSubscription`, `GlobalCluster` and `OptionGroup` are created; `AWS::RDS::DBSecurityGroup`
(EC2-Classic, retired by AWS) is not. Types it doesn't recognise, so doesn't create, include
`AWS::RDS::DBProxyEndpoint` (the CDK's `DatabaseProxy.addEndpoint`), `AWS::RDS::DBShardGroup`,
`AWS::RDS::Integration` and `AWS::RDS::CustomDBEngineVersion`. Secrets Manager's
`AWS::SecretsManager::SecretTargetAttachment` is not created either (see
`docs/consoles/secretsmanager.md`): the CDK attaches its generated credentials secret to the
database with one (from general knowledge, unverified), so on this release that secret holds
the username and password but not the host, port or engine.

### Console before iteration 2

Two pages, from `src/frontend/src/features/rds/` and `src/frontend/src/api/rds/` (the left
panel's one page is "Databases"):

- **Databases** (`/rds/databases`): every DB instance (`DescribeDBInstances`, all pages read
  before showing), as a table of identifier (a link to its page), engine and version, class,
  status (a badge, polled every few seconds while any DB instance is changing), endpoint and
  storage, with a delete button per row. An empty list says "Create a PostgreSQL database here,
  or deploy a stack that has one."
- **Create database:** a dialog with identifier, engine (PostgreSQL, MySQL or MariaDB, "the
  engines the emulator runs a real endpoint for"), version (`DescribeDBEngineVersions`, newest
  first), one of seven classes, storage (20 GiB by default), master username, the password
  managed in Secrets Manager (the default) or typed, an optional database name, and publicly
  accessible. It sends `CreateDBInstance`; nothing about networking, groups, tags, backups or
  deletion protection.
- **A DB instance's page** (`/rds/databases/$db`): identifier, status, engine and ARN; Stop or
  Start, Reboot, Modify and Delete; three tabs:
  - **Overview:** a Connect card with a `psql` (or `mysql`) command line and a connection URI
    with `<password>` in place of the password, both as plain text without copy buttons; where
    the password is (a button opening the master password secret in the Secrets Manager
    console, or "set at creation; RDS doesn't show it again"); a note that the emulator speaks
    the engine's protocol over TLS against an emulated engine. Then a details list: ARN,
    status, engine, class, storage, endpoint, port, master username, database name, backup
    retention, deletion protection, public access, VPC, subnet group and security groups (as
    plain IDs), availability zone, created, and pending changes.
  - **Snapshots:** this DB instance's snapshots, manual and automated (`DescribeDBSnapshots`
    by instance); take one, restore one to a new DB instance (identifier only), delete a manual
    one.
  - **Events:** `DescribeEvents` for this DB instance over the last 24 hours.
- **Modify:** class, storage, backup retention, deletion protection, and apply immediately.
- **Delete:** a confirmation with a final snapshot (named) or "skip the final snapshot", and a
  switch that turns deletion protection off first when it's on.
- **Smoke test:** creates `smoke-db` (PostgreSQL, managed password), waits for `available`,
  opens it and sees the `psql` command and the secret button (`32-rds`).
- **Tests:** `src/frontend/test/rds-map.test.ts` for the output mapping and the connect
  strings.

Missing or awkward, against the use cases below:

- **No DB clusters.** Aurora (the CDK's `DatabaseCluster`, about half as common as
  `DatabaseInstance` in code search) shows only as loose DB instances: no cluster, no writer or
  reader endpoint, no members, no cluster snapshots, no cluster stop or start. The connect card
  of a cluster member gives the instance endpoint, not the cluster endpoint apps use.
- **The password a stack made isn't found.** The CDK's default credentials are its own
  generated secret, not `ManageMasterUserPassword` (from general knowledge, unverified), so
  `MasterUserSecret` is empty and the card says the password was "set at creation". The secret
  is one step away through the stack (the DB instance's `aws:cloudformation:stack-name` tag,
  then the stack's stack resources), if the release tags what it creates (see Probe).
- **Nothing to copy.** No copy buttons on the command, URI, endpoint, port or ARN; the URI keeps
  `<password>` even when the password is one Reveal away in Secrets Manager; no `DATABASE_URL`
  or environment variable form.
- **No way to look inside.** Seeing or seeding data needs an outside client. Nothing in the
  console runs SQL, though the release implements the Data API for clusters.
- **Snapshots only per DB instance.** A final snapshot left by deleting a DB instance (the
  CDK's default removal policy is a snapshot, from general knowledge, unverified) can't be found,
  restored or deleted anywhere in the console. No cluster snapshots, no copy, no point in time.
- **Configuration is text.** Subnet group, VPC and security groups are bare IDs, not links to
  the VPC console that exists; parameter groups, option group, tags, log exports, IAM database
  authentication, encryption and the CA certificate aren't shown; no link to the stack.
- **No logs.** `DescribeDBLogFiles` and `DownloadDBLogFilePortion` are implemented but unused.
- **Events are narrow:** one DB instance, the last day only, no snapshot or cluster events.
- **Modify is narrow:** no master password reset (typed, or `RotateMasterUserPassword`), no
  public access, IAM database authentication, parameter group or engine version change.
- **Status polling:** `dbSettledStatuses` in `api/rds/map.ts` lacks `incompatible-create`,
  `insufficient-capacity`, `upgrade-failed` and `inaccessible-encryption-credentials-recoverable`,
  which AWS's status table lists as lasting; a DB instance stuck in one would be polled forever.
- **Small things:** the empty state names only PostgreSQL though the form offers MySQL and
  MariaDB; the list has no filter and no column for the cluster or the stack a DB instance
  belongs to; create can't choose a subnet group, security group or parameter group, so a
  database made here can't join a stack's network.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples (from AWS's code library pages; the examples
repository couldn't be read through the GitHub API from this session), and what the CDK's
constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| DescribeDBInstances | 791 | 6,792 |
| DescribeDBClusters | 421 | 2,496 |
| CreateDBInstance | 249 | 2,900 |
| DeleteDBInstance | 234 | 1,860 |
| CreateDBCluster | 179 | |
| ModifyDBInstance | 175 | |
| DescribeDBEngineVersions | 133 | |
| DescribeDBSnapshots | 120 | |
| CreateDBSubnetGroup | 117 | |
| RebootDBInstance | 115 | |
| CreateDBClusterSnapshot | 93 | |
| CreateDBParameterGroup | 87 | |
| StartDBInstance | 86 | |
| StopDBInstance | 83 | |
| CreateDBSnapshot | 74 | 972 |
| RestoreDBInstanceFromDBSnapshot | 48 | |
| CreateDBInstanceReadReplica | 44 | |
| DescribeDBLogFiles | 39 | |
| RestoreDBInstanceToPointInTime | 35 | |

The RDS API is mostly driven by infrastructure code, not application code, so the counts are
small next to S3's. CDK usage in TypeScript: `new rds.DatabaseInstance(` 1,968, `new
rds.DatabaseCluster(` 952; the Data API's `ExecuteStatementCommand` (with `client-rds-data`)
471. Counts are GitHub's estimates, with forks, vendored code and tests.

- **AWS's "get started with DB instances" scenario** (.NET, C++, Go, Java):
  `DescribeDBEngineVersions`, `CreateDBParameterGroup`, `DescribeDBParameterGroups`,
  `DescribeDBParameters`, `ModifyDBParameterGroup`, `DescribeOrderableDBInstanceOptions`,
  `CreateDBInstance`, polling `DescribeDBInstances` until `available`, a connection string from
  the endpoint and port, `CreateDBSnapshot` polled until `available`, `DeleteDBInstance` with
  `SkipFinalSnapshot`, `DeleteDBParameterGroup`.
  [GetStartedInstances](https://docs.aws.amazon.com/es_en/code-library/latest/ug/rds_example_rds_Scenario_GetStartedInstances_section.html)
- **AWS's JavaScript v3 examples** have no RDS action examples at all: one Aurora Serverless
  app through the Data API, and a Lambda function that connects with an IAM token
  (`@aws-sdk/rds-signer`) and `mysql2`. Application code talks SQL, not the RDS API.
  [javascript_3_rds](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_rds_code_examples.html)
- **The CDK:** `DatabaseCluster` is a writer and up to 15 readers, provisioned or Serverless
  v2, with a generated master password in Secrets Manager by default (username `admin`), and
  `enableDataApi`; `DatabaseInstance`, `DatabaseInstanceFromSnapshot` (`snapshotIdentifier`)
  and `DatabaseInstanceReadReplica`; "By default, the master password will be generated and
  stored in AWS Secrets Manager"; rotation adds a Lambda in the database's subnets.
  [README](https://cdn.jsdelivr.net/npm/aws-cdk-lib@2.267.0/aws-rds/README.md),
  [Python README](https://docs.aws.amazon.com/cdk/api/v2/python/aws_cdk.aws_rds/README.html).
  From general knowledge, unverified on a page: each construct also makes a DB subnet group
  and a security group, a `SecretTargetAttachment` for the generated secret, a parameter group
  when `parameters` are given, a log retention custom resource for `cloudwatchLogsRetention`,
  and the removal policy defaults to a snapshot.

Tiers:

- **Core:** `DescribeDBInstances`, `CreateDBInstance`, `DeleteDBInstance`, `ModifyDBInstance`,
  `DescribeDBClusters` (second in every count, and how Aurora shows), `DescribeDBEngineVersions`,
  the snapshot trio (`CreateDBSnapshot`, `DescribeDBSnapshots`,
  `RestoreDBInstanceFromDBSnapshot`), `DeleteDBSnapshot`, and Secrets Manager's
  `GetSecretValue` for the master password.
- **Common:** `StopDBInstance`, `StartDBInstance`, `RebootDBInstance`; cluster lifecycle and
  cluster snapshots; `DescribeEvents`; `ListTagsForResource`; reading the DB subnet group and
  DB parameter group a stack made (`DescribeDBSubnetGroups`, `DescribeDBParameterGroups`,
  `DescribeDBParameters`); `DescribeDBLogFiles` and `DownloadDBLogFilePortion`; Data API
  `ExecuteStatement`; `RestoreDBInstanceToPointInTime`; `CopyDBSnapshot`.
- **Rare or production-only:** read replicas, proxies, option groups, event subscriptions,
  custom endpoints, failover, blue/green, global clusters, reserved instances, capacity
  reservations, activity streams, exports to S3, zero-ETL integrations, certificates, tenant
  databases, shard groups, backup replication: Regions, money and high availability, which a
  single local instance doesn't have.

### Use cases

For a person running the emulator locally, most frequent first:

1. Connect to what a stack or their code made: the endpoint, port, user, database and password
   (from the RDS-managed secret or the CDK's own), copied as a command, a URI or environment
   variables, for a database or a cluster's writer endpoint.
2. Look inside or seed it: run a few SQL statements (create a table, insert fixtures, select
   rows) without opening another tool.
3. Reset state: snapshot a known-good database and restore it, or delete it, its snapshots and
   leftover final snapshots, turning deletion protection off on the way.
4. Check what the CDK configured: engine and version, class, storage, the cluster and its
   members, subnet group, security groups, parameter group (what was changed), log exports, IAM
   database authentication, tags and the stack it came from.
5. Watch a flow: status while creating, modifying, stopping or restoring; the events RDS
   recorded; the database's log (`log_statement=all` shows the SQL an app sent).
6. Make a database by hand for local development, in the same network as a stack's, or from a
   snapshot.
7. Stop and start a database to test an app's reconnection, or change its password to test
   rotation.

### How AWS presents it

Researched 2026-12-18 from the RDS user and getting-started guides; items marked (unverified)
come from general knowledge of the console, not from a page read.

- **Navigation:** Dashboard, Databases, Query editor, Performance insights, Snapshots, Exports
  in Amazon S3, Automated backups, Reserved instances, Proxies, Subnet groups, Parameter groups,
  Option groups, Custom engine versions, Zero-ETL integrations, Events, Event subscriptions,
  Recommendations, Certificate update (unverified as a set; Snapshots and Query editor read).
- **Databases:** a status per DB instance in the list, and a separate Maintenance column for
  pending maintenance; AWS's status table lists 35 statuses with whether each is billed.
  [accessing-monitoring](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/accessing-monitoring.html).
  A cluster's row expands to its writer and reader instances, with columns DB identifier, Role
  (Regional cluster, Writer instance, Reader instance, Instance), Engine, Region & AZ, Size,
  Status, CPU, Current activity (connections), Maintenance (unverified).
- **A database's page:** tabs Connectivity & security (endpoint, port, VPC, subnet group,
  security groups, public access, CA), Monitoring (CloudWatch metrics, Enhanced Monitoring, OS
  processes, Database Insights), Logs & events (CloudWatch alarms, recent events, log files),
  Configuration (master username, engine, class, storage, parameter and option groups, activity
  stream status), Maintenance & backups, Tags (the last two unverified).
  [EndpointAndPort](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_CommonTasks.Connect.EndpointAndPort.html),
  [logs-events-streams](https://docs.amazonaws.cn/en_us/AmazonRDS/latest/UserGuide/logs-events-streams-console.html),
  [USER_Monitoring](https://docs.aws.amazon.com/us_us/AmazonRDS/latest/UserGuide/USER_Monitoring.html).
  A log file can be viewed, watched (tailed) or downloaded (unverified). Actions: Modify, Stop
  temporarily, Reboot, Delete, Take snapshot, Restore to point in time, Create read replica
  (unverified as a menu).
- **Create database:** Easy create (engine, a Free tier or Sandbox size, an optional
  identifier, credentials self-managed or in Secrets Manager, the password; the rest defaulted
  and shown under "View default settings") or Standard create (templates, storage type and
  size, class by family, public access, VPC, subnet group, security groups, and more).
  [create-instance-overview](https://docs.aws.amazon.com/AmazonRDS/latest/gettingstartedguide/create-instance-overview.html)
- **Snapshots:** its own page in the navigation, with Manual, System, Shared with me, Public and
  Backup service tabs (the tabs unverified); Actions > Restore snapshot opens a full create
  form (identifier, class, connectivity, parameter and option groups, deletion protection).
  [RestoringFromSnapshot](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Tutorials.RestoringFromSnapshot.html)
- **Query editor:** for Aurora clusters with the Data API on. Pick the cluster, a user and
  password (or new credentials, which it keeps in Secrets Manager) and a database; run SQL with
  Ctrl+Enter, auto-commit or transaction mode, stop on error; Recent and Saved queries; export
  results to CSV. Also reached from a cluster's Connectivity & security tab.
  [query-editor](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/query-editor.html)

### How others present it

- **Google Cloud SQL:** an instance's Overview puts metrics, a "Connect to this instance" card
  (IP addresses, connection name, Cloud Shell), configuration, recent operations with logs, and
  maintenance on one page. **Cloud SQL Studio** opens from the instance's menu: sign in with a
  database user, an explorer of tables, columns and indexes with a "seed a SELECT" action, tabs
  of queries, Run or Run selected, results per statement; one session per run, 10 MB of
  results, five minutes. Worth taking: connect info first on the page, SQL in the console, a
  table list that writes the first query.
  [instance-info](https://docs.cloud.google.com/sql/docs/instance-info),
  [Cloud SQL Studio](https://docs.cloud.google.com/sql/docs/postgres/manage-data-using-studio)
- **Azure Database for PostgreSQL:** the create form starts with a workload type,
  Development (burstable, the default) or Production, and keeps the rest optional; the Overview
  shows the server name (endpoint) and admin login to copy; its docs give a ready `psql` line
  with `sslmode=require`. Worth taking: a "development" preset that hides production choices.
  A Connect page with connection strings per language, and a query editor in the portal
  (unverified).
  [quickstart-create-server-portal](https://learn.microsoft.com/azure/postgresql/flexible-server/quickstart-create-server-portal)
- **LocalStack:** runs real PostgreSQL, MariaDB, MySQL and SQL Server for RDS; defaults user,
  database and password to `test`; its resource browser creates, edits and removes instances
  and clusters, with no query editor; snapshots only for PostgreSQL; Secrets Manager isn't
  wired up for the Data API. Worth taking: nothing beyond the basics, which AWS Emulator UI has.
  [LocalStack RDS](https://docs.localstack.cloud/aws/services/rds/)
- **DBeaver's AWS Cloud Explorer** (paid editions): signs in to AWS and offers the account's
  databases to connect to from a list, so nobody types an endpoint. The page read doesn't
  detail how RDS credentials are found. Worth taking: hand a database to a desktop client in
  one step.
  [AWS Cloud Explorer](https://dbeaver.com/docs/dbeaver/24.3/AWS-Cloud-Explorer/)
- **Desktop database clients** (pgAdmin, DBeaver, TablePlus): a tree of databases, schemas and
  tables, a data grid per table, and a query window (unverified, general knowledge). They are
  where a person goes today; the console can make getting there one copy.

Ideas ranked for a person running the emulator locally:

1. A connect card that is ready to paste: copy buttons for the command, URI, endpoint, port,
   user and database; the password revealed from its secret and filled into the URI on
   request; a `DATABASE_URL` and `PGHOST`/`PGPORT`/`PGUSER`/`PGDATABASE` block (Azure's and
   Google's connect cards, AWS's Connectivity tab). For a cluster, the writer and reader
   endpoints.
2. Find the password wherever it lives: the RDS-managed secret, or the CDK's generated secret
   found through the stack the database came from (new; AWS's console can't).
3. Run SQL in the console (Cloud SQL Studio, the Aurora query editor), with the results as a
   table and a list of tables that writes a `SELECT`. For clusters with the HTTP endpoint this
   is the Data API, if the probe shows it works; for DB instances it would need the engine to
   speak the database's wire protocol, which needs a client package (asked for first).
4. DB clusters next to DB instances, members nested under their cluster (AWS's grouped
   Databases list), and a cluster page: endpoints, members and roles, cluster snapshots, stop and
   start, Data API on or off.
5. One Snapshots page for every snapshot, of DB instances and clusters, those of deleted ones
   included: restore, copy, delete several (AWS's Snapshots page). The local "reset" workflow.
6. Logs: list a database's log files, view the end of one and follow it (AWS's Logs & events).
7. Configuration as links: subnet group and security groups to the VPC console, the secret to
   Secrets Manager, the stack to CloudFormation; parameter group with only the changed
   parameters; tags (AWS's Configuration and Tags tabs).
8. Events for any source over up to 14 days, and status changes shown as they happen.
9. A create form with a local preset (Azure's Development workload, AWS's Easy create) plus
   "same network as" an existing database's subnet group and security groups, and create from a
   snapshot; a "reset master password" action.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **DB instances** are created as AWS describes them: `creating`, then `available` within a
  second; the endpoint is `127.0.0.1` on a port of its own; a managed password is an
  `rds!db-…` secret holding `{"username","password"}`. Subnet groups, parameter groups
  (`Source=user` lists only changed parameters), tags, deferred and immediate modifications,
  stop, start and reboot behave as AWS.
- **Snapshots:** create, copy and restore work; a final snapshot outlives its DB instance;
  deletion protection refuses a delete (`InvalidParameterCombination`).
- **Events** over a day and over 14 days; status changes are recorded.
- **Logs:** DescribeDBLogFiles lists `error/postgresql.log`; DownloadDBLogFilePortion returns
  its lines (the DB instance's lifecycle).
- **Aurora:** a cluster with writer and reader endpoints and members; the **Data API answers**
  ExecuteStatement for a cluster with its secret, and refuses a plain DB instance.
- psql isn't in the dev shell, so SQL through the endpoint wasn't run here; the existing console
  already documents the emulator's wire protocol.

What it should look for, from the model and AWS's docs:

- Engines: what `DescribeDBEngineVersions` lists for `postgres`, `mysql`, `mariadb`,
  `aurora-postgresql` and `aurora-mysql`; whether `DefaultOnly` gives one version and
  `DBParameterGroupFamily`; `Marker` paging at `MaxRecords` 20; what
  `DescribeOrderableDBInstanceOptions` offers.
- `CreateDBInstance`: `creating` with no `Endpoint`, then `available` with an endpoint this
  machine reaches, and how long that takes; `MasterUserSecret` and the secret's keys
  (`username`, `password`); whether the subnet group, security groups, parameter group, log
  exports and tags given are echoed back by `DescribeDBInstances`.
- SQL: whether `psql` connects with `sslmode=require`, runs DDL and DML, and whether
  `log_statement` from the parameter group has any effect.
- `ModifyDBInstance`: without `ApplyImmediately`, whether the change waits in
  `PendingModifiedValues` (AWS) or applies at once; with it, the `modifying` status;
  `RotateMasterUserPassword` and turning management off (AWS deletes the secret).
- Stop, start, reboot: `stopping`, `stopped`, `starting`, `rebooting`, and whether a stopped DB
  instance refuses connections and keeps its endpoint and port.
- Snapshots: `creating` with `PercentProgress`, then `available`; automated snapshots appearing
  when backup retention is on; `CopyDBSnapshot`; whether a restored DB instance holds the
  snapshot's data (rows), not only its settings; `RestoreDBInstanceToPointInTime` with
  `LatestRestorableTime`.
- Events: which actions record events, the categories, and whether `Duration` up to 14 days and
  source types other than `db-instance` work.
- Logs: whether `DescribeDBLogFiles` lists anything and `DownloadDBLogFilePortion` returns text.
- Aurora: `CreateDBCluster` with a writer DB instance; writer and reader endpoints, members with
  `IsClusterWriter`, a member's own endpoint; `HttpEndpointEnabled`; cluster stop, start and
  snapshot.
- Data API: whether `ExecuteStatement` runs SQL against the cluster with its secret (records,
  column metadata, `formatRecordsAs` JSON), and whether it refuses a plain DB instance's ARN as
  AWS does.
- Deletion: `DeleteDBInstance` refused while deletion protection is on; a final snapshot that
  outlives the DB instance; `DescribeDBInstanceAutomatedBackups` afterwards.
- CloudFormation: whether a DB instance a stack created carries the
  `aws:cloudformation:stack-name` tag (for finding the stack and its generated secret); a
  deploy of the CDK's `DatabaseInstance` belongs in a separate check through the Deploy page.

The probe script, to run again on a new release (it needs `jq`, and uses `psql` when present):

```sh
#!/usr/bin/env bash
# Probes RDS on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-rds.sh
set -uo pipefail

db=probe-db
tmp="$(mktemp -d)"
rds() { aws rds "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
# Polls DescribeDBInstances until the DB instance reaches a status, at most 120 s.
wait_db() {
  local id="$1" want="$2" status=""
  for _ in $(seq 1 60); do
    status="$(dbf "$id" .DBInstanceStatus 2>/dev/null)"
    [ "$status" = "$want" ] && { echo "$id: $status"; return 0; }
    sleep 2
  done
  check "$id stayed $status, never $want"
}
# One field of a DB instance or DB cluster, raw: dbf <id> <jq path>.
dbf() {
  aws rds describe-db-instances --db-instance-identifier "$1" --output json |
    jq -r ".DBInstances[0]$2"
}
clf() {
  aws rds describe-db-clusters --db-cluster-identifier "$1" --output json | jq -r ".DBClusters[0]$2"
}
wait_snapshot() {
  local id="$1" status=""
  for _ in $(seq 1 60); do
    status="$(aws rds describe-db-snapshots --db-snapshot-identifier "$id" --output json \
      2>/dev/null | jq -r '.DBSnapshots[0].Status')"
    [ "$status" = available ] && { echo "$id: available"; return 0; }
    sleep 2
  done
  check "snapshot $id stayed $status"
}

step "DescribeDBEngineVersions: engines, default versions, paging with MaxRecords 20"
for e in postgres mysql mariadb aurora-postgresql aurora-mysql; do
  printf '%s: ' "$e"
  aws rds describe-db-engine-versions --engine "$e" --output json 2>&1 |
    jq -c '[.DBEngineVersions[].EngineVersion] | {count: length, newest: .[-1]}'
done
aws rds describe-db-engine-versions --engine postgres --max-records 20 --no-paginate \
  --output json | jq '{count: (.DBEngineVersions | length), Marker}'
rds describe-db-engine-versions --engine postgres --default-only \
  --query 'DBEngineVersions[].[EngineVersion,DBParameterGroupFamily]'
check "AWS: postgres has dozens of versions; DefaultOnly gives one; Marker past 20"

step "DescribeOrderableDBInstanceOptions (what the create form could offer)"
rds describe-orderable-db-instance-options --engine postgres --max-records 20 \
  --query 'OrderableDBInstanceOptions[].DBInstanceClass'

step "CreateDBSubnetGroup and CreateDBParameterGroup, as the CDK makes them"
ec2() { aws ec2 "$@" --output json; }
vpc="$(ec2 create-vpc --cidr-block 10.9.0.0/16 | jq -r .Vpc.VpcId)"
s1="$(ec2 create-subnet --vpc-id "$vpc" --cidr-block 10.9.1.0/24 --availability-zone us-east-1a |
  jq -r .Subnet.SubnetId)"
s2="$(ec2 create-subnet --vpc-id "$vpc" --cidr-block 10.9.2.0/24 --availability-zone us-east-1b |
  jq -r .Subnet.SubnetId)"
sg="$(ec2 create-security-group --group-name probe-db --description probe --vpc-id "$vpc" |
  jq -r .GroupId)"
rds create-db-subnet-group --db-subnet-group-name probe-subnets \
  --db-subnet-group-description probe --subnet-ids "$s1" "$s2"
family="$(aws rds describe-db-engine-versions --engine postgres --default-only --output json |
  jq -r '.DBEngineVersions[0].DBParameterGroupFamily')"
rds create-db-parameter-group --db-parameter-group-name probe-params \
  --db-parameter-group-family "$family" --description probe
rds modify-db-parameter-group --db-parameter-group-name probe-params \
  --parameters 'ParameterName=log_statement,ParameterValue=all,ApplyMethod=immediate'
rds describe-db-parameters --db-parameter-group-name probe-params --source user \
  --query 'Parameters[].[ParameterName,ParameterValue,ApplyType]'
aws rds describe-db-parameters --db-parameter-group-name probe-params --max-records 20 \
  --no-paginate --output json | jq '{count: (.Parameters | length), Marker}'
check "AWS: Source=user lists only log_statement; the full list pages with Marker"

step "CreateDBInstance (postgres, managed password, in the subnet group, with tags)"
rds create-db-instance --db-instance-identifier "$db" --engine postgres \
  --db-instance-class db.t3.micro --allocated-storage 20 --master-username postgres \
  --manage-master-user-password --db-name app --db-subnet-group-name probe-subnets \
  --vpc-security-group-ids "$sg" --db-parameter-group-name probe-params \
  --backup-retention-period 1 --enable-cloudwatch-logs-exports postgresql \
  --tags Key=env,Value=probe \
  --query 'DBInstance.[DBInstanceStatus,Endpoint,MasterUserSecret.SecretArn]'
check "AWS: status creating, no Endpoint yet, a MasterUserSecret ARN"
wait_db "$db" available

step "DescribeDBInstances: endpoint, groups, secret, parameter group, log exports"
rds describe-db-instances --db-instance-identifier "$db" --query 'DBInstances[0].{
  Endpoint:Endpoint, Status:DBInstanceStatus, Secret:MasterUserSecret,
  SubnetGroup:DBSubnetGroup.DBSubnetGroupName, Vpc:DBSubnetGroup.VpcId,
  SecurityGroups:VpcSecurityGroups, Params:DBParameterGroups,
  Logs:EnabledCloudwatchLogsExports,
  Encrypted:StorageEncrypted, Iam:IAMDatabaseAuthenticationEnabled, Az:AvailabilityZone,
  Tags:TagList, ResourceId:DbiResourceId, CaCert:CACertificateIdentifier}'
check "Endpoint is reachable from this machine (127.0.0.1 or localhost, its own port)"

step "The master password secret, and a session through the endpoint"
arn="$(dbf "$db" .MasterUserSecret.SecretArn)"
secret() {
  aws secretsmanager get-secret-value --secret-id "$1" --output json | jq -r .SecretString
}
secret "$arn" | jq 'keys'
host="$(dbf "$db" .Endpoint.Address)"
port="$(dbf "$db" .Endpoint.Port)"
pass="$(secret "$arn" | jq -r .password)"
if command -v psql >/dev/null; then
  PGPASSWORD="$pass" psql "host=$host port=$port user=postgres dbname=app sslmode=require" \
    -c 'create table t (id int primary key, name text)' -c "insert into t values (1, 'one')" \
    -c 'select * from t' -c 'select version()' 2>&1
else
  check "no psql here: connect by hand to see whether SQL runs"
fi

step "Tags: AddTagsToResource, ListTagsForResource, RemoveTagsFromResource"
dbarn="$(dbf "$db" .DBInstanceArn)"
rds add-tags-to-resource --resource-name "$dbarn" --tags Key=team,Value=x
rds list-tags-for-resource --resource-name "$dbarn"
rds remove-tags-from-resource --resource-name "$dbarn" --tag-keys team
rds list-tags-for-resource --resource-name "$dbarn" --query 'TagList[].Key'

step "ModifyDBInstance: deferred (PendingModifiedValues), then at once"
rds modify-db-instance --db-instance-identifier "$db" --db-instance-class db.t3.small \
  --query 'DBInstance.[DBInstanceClass,PendingModifiedValues]'
check "AWS: class unchanged, db.t3.small under PendingModifiedValues"
rds modify-db-instance --db-instance-identifier "$db" --allocated-storage 30 \
  --deletion-protection --apply-immediately \
  --query 'DBInstance.[DBInstanceStatus,AllocatedStorage,DeletionProtection]'
wait_db "$db" available
rds describe-valid-db-instance-modifications --db-instance-identifier "$db" \
  --query 'ValidDBInstanceModificationsMessage.Storage[0]'

step "Reset the master password: RotateMasterUserPassword, and switching to a typed one"
rds modify-db-instance --db-instance-identifier "$db" --rotate-master-user-password \
  --apply-immediately --query 'DBInstance.MasterUserSecret'
rds modify-db-instance --db-instance-identifier "$db" --no-manage-master-user-password \
  --master-user-password 'typed-password-1' --apply-immediately \
  --query 'DBInstance.MasterUserSecret'
check "AWS: the secret is deleted when management is turned off"
wait_db "$db" available

step "Stop, Start, Reboot: statuses on the way"
rds stop-db-instance --db-instance-identifier "$db" --query 'DBInstance.DBInstanceStatus'
wait_db "$db" stopped
rds describe-db-instances --db-instance-identifier "$db" --query 'DBInstances[0].Endpoint'
check "AWS: a stopped DB instance keeps its endpoint; connections refused"
rds start-db-instance --db-instance-identifier "$db" --query 'DBInstance.DBInstanceStatus'
wait_db "$db" available
rds reboot-db-instance --db-instance-identifier "$db" --query 'DBInstance.DBInstanceStatus'
wait_db "$db" available

step "Snapshots: create, describe (with PercentProgress), copy, restore to a new DB instance"
rds create-db-snapshot --db-instance-identifier "$db" --db-snapshot-identifier probe-snap \
  --query 'DBSnapshot.[Status,SnapshotType,PercentProgress]'
wait_snapshot probe-snap
rds copy-db-snapshot --source-db-snapshot-identifier probe-snap \
  --target-db-snapshot-identifier probe-snap-copy --query 'DBSnapshot.Status'
rds describe-db-snapshots \
  --query 'DBSnapshots[].[DBSnapshotIdentifier,DBInstanceIdentifier,SnapshotType,Status]'
check "AWS: automated snapshots appear (backup retention 1) with SnapshotType automated"
rds restore-db-instance-from-db-snapshot --db-snapshot-identifier probe-snap \
  --db-instance-identifier probe-restored --db-subnet-group-name probe-subnets \
  --query 'DBInstance.[DBInstanceStatus,Endpoint]'
wait_db probe-restored available
if command -v psql >/dev/null; then
  rport="$(dbf probe-restored .Endpoint.Port)"
  PGPASSWORD='typed-password-1' \
    psql "host=$host port=$rport user=postgres dbname=app sslmode=require" \
    -c 'select * from t' 2>&1
  check "the restored DB instance holds the row from before the snapshot (data, not metadata)"
fi

step "RestoreDBInstanceToPointInTime (latest restorable time)"
dbf "$db" .LatestRestorableTime
rds restore-db-instance-to-point-in-time --source-db-instance-identifier "$db" \
  --target-db-instance-identifier probe-pitr --use-latest-restorable-time \
  --db-subnet-group-name probe-subnets --query 'DBInstance.DBInstanceStatus'

step "Events: by source, by type, over the default hour and over 14 days"
rds describe-events --source-identifier "$db" --source-type db-instance --duration 1440 \
  --query 'Events[].[Date,Message,EventCategories]'
rds describe-events --source-type db-snapshot --duration 1440 \
  --query 'Events[].[SourceIdentifier,Message]'
rds describe-events --duration 20160 --query 'length(Events)'
check "AWS: creation, backup, stop, start, reboot, modify, snapshot events; 14 days at most"

step "Logs: DescribeDBLogFiles, DownloadDBLogFilePortion"
logs="$(aws rds describe-db-log-files --db-instance-identifier "$db" --output json)"
echo "$logs" | jq -c '.DescribeDBLogFiles[] | [.LogFileName, .Size, .LastWritten]'
logfile="$(echo "$logs" | jq -r '.DescribeDBLogFiles[0].LogFileName')"
if [ "$logfile" != null ]; then
  aws rds download-db-log-file-portion --db-instance-identifier "$db" \
    --log-file-name "$logfile" --starting-token 0 --output text 2>&1 | head -20
else
  check "no log files"
fi

step "Aurora: CreateDBCluster (postgres), a writer DB instance, DescribeDBClusters"
rds create-db-cluster --db-cluster-identifier probe-cluster --engine aurora-postgresql \
  --master-username postgres --manage-master-user-password --db-subnet-group-name probe-subnets \
  --enable-http-endpoint \
  --query 'DBCluster.[Status,Endpoint,ReaderEndpoint,Port,MasterUserSecret.SecretArn]'
rds create-db-instance --db-instance-identifier probe-writer --db-cluster-identifier probe-cluster \
  --engine aurora-postgresql --db-instance-class db.r6g.large --query 'DBInstance.DBInstanceStatus'
wait_db probe-writer available
rds describe-db-clusters --db-cluster-identifier probe-cluster --query 'DBClusters[0].{
  Status:Status, Endpoint:Endpoint, Reader:ReaderEndpoint, Port:Port, Members:DBClusterMembers,
  Http:HttpEndpointEnabled, Secret:MasterUserSecret}'
rds describe-db-instances --db-instance-identifier probe-writer \
  --query 'DBInstances[0].[DBClusterIdentifier,Endpoint,AllocatedStorage]'
rds describe-db-cluster-endpoints --db-cluster-identifier probe-cluster \
  --query 'DBClusterEndpoints[].[EndpointType,Endpoint,Status]'
check "AWS: writer and reader endpoints; members with IsClusterWriter; HttpEndpointEnabled"

step "Data API on the cluster: ExecuteStatement with the cluster's secret"
carn="$(clf probe-cluster .DBClusterArn)"
csec="$(clf probe-cluster .MasterUserSecret.SecretArn)"
aws rds-data execute-statement --resource-arn "$carn" --secret-arn "$csec" --database postgres \
  --sql 'select 1 as one, now() as at' --include-result-metadata --format-records-as JSON \
  --output json 2>&1
aws rds-data execute-statement --resource-arn "$dbarn" --secret-arn "$arn" --database app \
  --sql 'select 1' --output json 2>&1
check "AWS: the Data API answers for the cluster, and refuses a plain DB instance"

step "Cluster lifecycle: stop, start, cluster snapshot"
rds stop-db-cluster --db-cluster-identifier probe-cluster --query 'DBCluster.Status'
sleep 5
rds start-db-cluster --db-cluster-identifier probe-cluster --query 'DBCluster.Status'
sleep 5
rds create-db-cluster-snapshot --db-cluster-identifier probe-cluster \
  --db-cluster-snapshot-identifier probe-cluster-snap --query 'DBClusterSnapshot.Status'
rds describe-db-cluster-snapshots \
  --query 'DBClusterSnapshots[].[DBClusterSnapshotIdentifier,Status,SnapshotType]'

step "DeleteDBInstance while deletion protection is on (AWS: InvalidParameterCombination)"
rds delete-db-instance --db-instance-identifier "$db" --skip-final-snapshot
rds modify-db-instance --db-instance-identifier "$db" --no-deletion-protection \
  --apply-immediately --query 'DBInstance.DeletionProtection'

step "DeleteDBInstance with a final snapshot; the snapshot outlives it"
rds delete-db-instance --db-instance-identifier "$db" --final-db-snapshot-identifier probe-final \
  --query 'DBInstance.DBInstanceStatus'
sleep 10
rds describe-db-instances --db-instance-identifier "$db" --query 'DBInstances[0].DBInstanceStatus'
rds describe-db-snapshots --db-snapshot-identifier probe-final \
  --query 'DBSnapshots[0].[DBInstanceIdentifier,Status]'
rds describe-db-instance-automated-backups \
  --query 'DBInstanceAutomatedBackups[].[DBInstanceIdentifier,Status]'
check "AWS: a deleted DB instance's final snapshot stays listed; automated backups go by default"

step "Clean up: replicas of the probe, the cluster, snapshots, groups"
for id in probe-restored probe-pitr probe-writer; do
  rds delete-db-instance --db-instance-identifier "$id" --skip-final-snapshot \
    --query 'DBInstance.DBInstanceStatus'
done
sleep 10
rds delete-db-cluster --db-cluster-identifier probe-cluster --skip-final-snapshot \
  --query 'DBCluster.Status'
for s in probe-snap probe-snap-copy probe-final; do
  rds delete-db-snapshot --db-snapshot-identifier "$s" --query 'DBSnapshot.Status'
done
rds delete-db-cluster-snapshot --db-cluster-snapshot-identifier probe-cluster-snap \
  --query 'DBClusterSnapshot.Status'
sleep 10
rds delete-db-parameter-group --db-parameter-group-name probe-params
rds delete-db-subnet-group --db-subnet-group-name probe-subnets
rds describe-db-instances --query 'DBInstances[].[DBInstanceIdentifier,DBInstanceStatus]'
rds describe-db-clusters --query 'DBClusters[].[DBClusterIdentifier,Status]'
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** as now (DescribeDBInstances, CreateDBInstance, ModifyDBInstance, DeleteDBInstance,
  snapshots, DescribeEvents), plus GetSecretValue for the managed password, on request.
- **Common:** DescribeDBLogFiles and DownloadDBLogFilePortion (a Logs tab).
- **Left out:** DB clusters and the Data API (a cluster page of their own: next iteration),
  running SQL against a DB instance (needs a wire-protocol client package, to be asked for), the
  CDK secret found through its stack.

### Workflows

- Connect from a terminal or an app: copy the client command, the URI or an environment block
  (`PG*`, `MYSQL_*`, `DATABASE_URL`), with the managed password filled in on request.
- Read what a DB instance logged, and follow it.

### Layouts

A. **The database page's tabs, extended (recommended).** The connect card grows copy buttons,
   the password and the environment block; a Logs tab between Snapshots and Events.

B. **A Connect page of its own** per database. One more route for what fits in the card.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term; `@aws-sdk/client-rds`
was already a dev dependency. The password is read only when the person asks, kept in the
card's state only, and forgotten by Hide.

## Build

Built 2026-12-19, layout A.

- `features/rds/connect.ts`: the URI with the password filled in (encoded, quotes too, so the
  shell line holds), the environment block, the password from a managed secret.
- `connect-card.tsx`: copy on each block; Fill in the password and Hide the password.
  `logs.tsx`: log files, the last 400 lines of one, Follow. `api/rds`: DescribeDBLogFiles,
  DownloadDBLogFilePortion (following markers), their hooks.
- Tests: `test/rds-connect.test.ts`. Smoke: the password filled in, then a log file read.

Left for the next iteration: DB clusters with their endpoints and the Data API's query editor;
SQL against a DB instance (a client package, asked first); the CDK secret through its stack;
events over 14 days.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
