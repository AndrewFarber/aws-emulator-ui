// RDS: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { Jsonified, RDS } from "../sdk"
import type { DbEvent, DbInstance, DbSnapshot } from "./client"

/** DB instance statuses that last until nothing more is happening. Any other one is a change. */
const dbSettledStatuses = [
  "available",
  "stopped",
  "failed",
  "storage-full",
  "inaccessible-encryption-credentials",
  "incompatible-network",
  "incompatible-option-group",
  "incompatible-parameters",
  "incompatible-restore",
  "restore-error",
]

/** A pending value worth showing: set, and not an empty string. */
function isPendingValue(value: unknown): boolean {
  return value !== null && value !== undefined && value !== ""
}

/** A DB instance, from DescribeDBInstances; pending changes as "Member: value". */
export function toDbInstance(d: Jsonified<RDS.DBInstance>): DbInstance {
  const pending = Object.entries(d.PendingModifiedValues ?? {}).filter(([, v]) => isPendingValue(v))
  return {
    identifier: d.DBInstanceIdentifier ?? "",
    arn: d.DBInstanceArn ?? "",
    engine: d.Engine ?? "",
    engineVersion: d.EngineVersion ?? "",
    instanceClass: d.DBInstanceClass ?? "",
    status: d.DBInstanceStatus ?? "",
    storageGb: d.AllocatedStorage ?? 0,
    storageType: d.StorageType ?? undefined,
    endpointHost: d.Endpoint?.Address ?? undefined,
    endpointPort: d.Endpoint?.Port ?? undefined,
    masterUsername: d.MasterUsername ?? "",
    databaseName: d.DBName ?? undefined,
    masterSecretArn: d.MasterUserSecret?.SecretArn ?? undefined,
    masterSecretStatus: d.MasterUserSecret?.SecretStatus ?? undefined,
    vpcId: d.DBSubnetGroup?.VpcId ?? undefined,
    subnetGroup: d.DBSubnetGroup?.DBSubnetGroupName ?? undefined,
    securityGroups: (d.VpcSecurityGroups ?? []).map((g) => g.VpcSecurityGroupId ?? ""),
    availabilityZone: d.AvailabilityZone ?? undefined,
    publiclyAccessible: d.PubliclyAccessible ?? false,
    deletionProtection: d.DeletionProtection ?? false,
    backupRetentionDays: d.BackupRetentionPeriod ?? 0,
    created: d.InstanceCreateTime ?? undefined,
    pendingChanges: pending.map(([member, value]) => `${member}: ${JSON.stringify(value)}`),
  }
}

/** A snapshot, from DescribeDBSnapshots. */
export function toDbSnapshot(s: Jsonified<RDS.DBSnapshot>): DbSnapshot {
  return {
    identifier: s.DBSnapshotIdentifier ?? "",
    arn: s.DBSnapshotArn ?? "",
    type: s.SnapshotType ?? "",
    status: s.Status ?? "",
    created: s.SnapshotCreateTime ?? undefined,
    engine: s.Engine ?? "",
    engineVersion: s.EngineVersion ?? "",
    storageGb: s.AllocatedStorage ?? 0,
    progress: s.PercentProgress ?? undefined,
  }
}

/** An event, from DescribeEvents. */
export function toDbEvent(e: Jsonified<RDS.Event>): DbEvent {
  return {
    date: e.Date ?? "",
    message: e.Message ?? "",
    categories: e.EventCategories ?? [],
  }
}

/** Whether a DB instance is in the middle of a change (creating, stopping, modifying…). */
export function dbIsSettling(db: DbInstance): boolean {
  return !dbSettledStatuses.includes(db.status)
}

/** Whether a snapshot is still being taken or copied. */
export function dbSnapshotIsSettling(snapshot: DbSnapshot): boolean {
  return snapshot.status !== "available" && snapshot.status !== "failed"
}

/** The database a client connects to: the one created with the DB instance, or the engine's own. */
function dbConnectDatabase(db: DbInstance): string {
  if (db.databaseName) return db.databaseName
  return db.engine === "postgres" ? "postgres" : ""
}

/**
 * The command line that opens a session on a DB instance's endpoint: psql for
 * PostgreSQL (TLS required, as RDS for PostgreSQL 15 and later requires it),
 * mysql otherwise. It prompts for the password.
 */
export function dbClientCommand(db: DbInstance): string {
  const host = db.endpointHost ?? "<host>"
  const port = db.endpointPort ?? "<port>"
  const database = dbConnectDatabase(db)
  if (db.engine === "postgres") {
    return `psql "host=${host} port=${port} user=${db.masterUsername} dbname=${database} sslmode=require"`
  }
  return `mysql --host=${host} --port=${port} --user=${db.masterUsername} --password ${database}`.trim()
}

/** A connection URI for a DB instance's endpoint, with a placeholder for the password. */
export function dbConnectionUri(db: DbInstance): string {
  const host = db.endpointHost ?? "<host>"
  const port = db.endpointPort ?? "<port>"
  const database = dbConnectDatabase(db)
  const user = encodeURIComponent(db.masterUsername)
  if (db.engine === "postgres") {
    return `postgresql://${user}:<password>@${host}:${port}/${database}?sslmode=require`
  }
  return `mysql://${user}:<password>@${host}:${port}/${database}`
}
