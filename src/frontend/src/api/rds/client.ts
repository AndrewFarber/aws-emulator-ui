// RDS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { Jsonified, RDS } from "../sdk"
import { toDbEvent, toDbInstance, toDbSnapshot } from "./map"

export { dbClientCommand, dbConnectionUri, dbIsSettling, dbSnapshotIsSettling } from "./map"

/** Amazon RDS's service ID. */
const rdsService = "rds"

/** The engines the emulator runs a real endpoint for: PostgreSQL, MySQL and MariaDB. */
export const rdsEngines = ["postgres", "mysql", "mariadb"] as const

export type RdsEngine = (typeof rdsEngines)[number]

/** A few common DB instance classes, smallest first; db.t3.micro is the default. */
export const dbInstanceClasses = [
  "db.t3.micro",
  "db.t3.small",
  "db.t3.medium",
  "db.t4g.micro",
  "db.t4g.small",
  "db.m5.large",
  "db.r5.large",
] as const

/** A DB instance (a database), as the list and its page show it. */
export type DbInstance = {
  identifier: string
  arn: string
  engine: string
  engineVersion: string
  instanceClass: string
  status: string
  storageGb: number
  storageType?: string
  /** Set once the DB instance has an endpoint (not while it's being created). */
  endpointHost?: string
  endpointPort?: number
  masterUsername: string
  /** The database created with the DB instance, when one was named. */
  databaseName?: string
  /** The Secrets Manager secret holding the master password, when RDS manages it. */
  masterSecretArn?: string
  masterSecretStatus?: string
  vpcId?: string
  subnetGroup?: string
  securityGroups: string[]
  availabilityZone?: string
  publiclyAccessible: boolean
  deletionProtection: boolean
  backupRetentionDays: number
  created?: string
  /** Changes waiting for the next maintenance window, as "Member: value". */
  pendingChanges: string[]
}

/** One of a DB instance's log files. */
export type DbLogFile = {
  name: string
  size: number
  /** When it was last written, in milliseconds since the epoch. */
  lastWritten?: number
}

/** The master password: generated and kept in Secrets Manager, or one typed in. */
export type DbMasterPassword = { managed: true } | { managed: false; password: string }

/** What the create form sends. */
export type DbNewInstance = {
  identifier: string
  engine: RdsEngine
  /** Empty for the engine's default version. */
  engineVersion: string
  instanceClass: string
  storageGb: number
  masterUsername: string
  password: DbMasterPassword
  /** Empty for none. */
  databaseName: string
  publiclyAccessible: boolean
}

/** What the modify form sends. */
export type DbModification = {
  instanceClass: string
  storageGb: number
  backupRetentionDays: number
  deletionProtection: boolean
  /** Now, rather than in the next maintenance window. */
  applyImmediately: boolean
}

/** How a DB instance is deleted: with no final snapshot, or with one of this name. */
export type DbDeletion =
  | { skipFinalSnapshot: true }
  | { skipFinalSnapshot: false; finalSnapshot: string }

/** One snapshot of a DB instance. */
export type DbSnapshot = {
  identifier: string
  arn: string
  /** manual, or automated (RDS's own, which only it deletes). */
  type: string
  status: string
  created?: string
  engine: string
  engineVersion: string
  storageGb: number
  progress?: number
}

/** One event RDS recorded for a source. */
export type DbEvent = {
  date: string
  message: string
  categories: string[]
}

/** The DB instances of one DescribeDBInstances request, following Marker. */
async function describeDbInstances(
  instance: string,
  input: Jsonified<RDS.DescribeDBInstancesMessage>,
): Promise<DbInstance[]> {
  const databases: DbInstance[] = []
  let marker: string | undefined
  do {
    const output = await sdkCall<RDS.DescribeDBInstancesMessage, RDS.DBInstanceMessage>(
      instance,
      rdsService,
      "DescribeDBInstances",
      { ...input, ...(marker ? { Marker: marker } : {}) },
    )
    databases.push(...(output.DBInstances ?? []).map(toDbInstance))
    marker = output.Marker ?? undefined
  } while (marker)
  return databases
}

/** The CreateDBInstance input for a new DB instance; the password only when typed. */
function createDbInstanceInput(db: DbNewInstance): Jsonified<RDS.CreateDBInstanceMessage> {
  const input: Jsonified<RDS.CreateDBInstanceMessage> = {
    DBInstanceIdentifier: db.identifier,
    Engine: db.engine,
    DBInstanceClass: db.instanceClass,
    AllocatedStorage: db.storageGb,
    MasterUsername: db.masterUsername,
    PubliclyAccessible: db.publiclyAccessible,
  }
  if (db.engineVersion) {
    input.EngineVersion = db.engineVersion
  }
  if (db.databaseName) {
    input.DBName = db.databaseName
  }
  if (db.password.managed) {
    input.ManageMasterUserPassword = true
  } else {
    input.MasterUserPassword = db.password.password
  }
  return input
}

export const rds = {
  /** Every DB instance, following Marker. */
  listDbInstances: (instance: string): Promise<DbInstance[]> => describeDbInstances(instance, {}),

  /** One DB instance, by identifier. */
  getDbInstance: async (instance: string, identifier: string): Promise<DbInstance> => {
    const [found] = await describeDbInstances(instance, { DBInstanceIdentifier: identifier })
    if (!found) {
      throw new Error(`No database named ${identifier}`)
    }
    return found
  },

  /** An engine's versions, newest first. */
  listEngineVersions: async (instance: string, engine: RdsEngine): Promise<string[]> => {
    const versions: string[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<RDS.DescribeDBEngineVersionsMessage, RDS.DBEngineVersionMessage>(
        instance,
        rdsService,
        "DescribeDBEngineVersions",
        { Engine: engine, ...(marker ? { Marker: marker } : {}) },
      )
      versions.push(...(output.DBEngineVersions ?? []).map((v) => v.EngineVersion ?? ""))
      marker = output.Marker ?? undefined
    } while (marker)
    return versions.reverse()
  },

  /** Creates a DB instance. RDS answers at once; the DB instance is "creating" until ready. */
  createDbInstance: (instance: string, db: DbNewInstance) =>
    sdkCall<RDS.CreateDBInstanceMessage, RDS.CreateDBInstanceResult>(
      instance,
      rdsService,
      "CreateDBInstance",
      createDbInstanceInput(db),
    ),

  /** Changes a DB instance's class, storage, backup retention and deletion protection. */
  modifyDbInstance: (instance: string, identifier: string, change: DbModification) =>
    sdkCall<RDS.ModifyDBInstanceMessage, RDS.ModifyDBInstanceResult>(
      instance,
      rdsService,
      "ModifyDBInstance",
      {
        DBInstanceIdentifier: identifier,
        DBInstanceClass: change.instanceClass,
        AllocatedStorage: change.storageGb,
        BackupRetentionPeriod: change.backupRetentionDays,
        DeletionProtection: change.deletionProtection,
        ApplyImmediately: change.applyImmediately,
      },
    ),

  /** Turns deletion protection off at once, so the DB instance can be deleted. */
  turnOffDeletionProtection: (instance: string, identifier: string) =>
    sdkCall<RDS.ModifyDBInstanceMessage, RDS.ModifyDBInstanceResult>(
      instance,
      rdsService,
      "ModifyDBInstance",
      { DBInstanceIdentifier: identifier, DeletionProtection: false, ApplyImmediately: true },
    ),

  /** Deletes a DB instance, with or without a final snapshot. */
  deleteDbInstance: (instance: string, identifier: string, deletion: DbDeletion) => {
    if (deletion.skipFinalSnapshot) {
      return sdkCall<RDS.DeleteDBInstanceMessage, RDS.DeleteDBInstanceResult>(
        instance,
        rdsService,
        "DeleteDBInstance",
        { DBInstanceIdentifier: identifier, SkipFinalSnapshot: true },
      )
    }
    return sdkCall<RDS.DeleteDBInstanceMessage, RDS.DeleteDBInstanceResult>(
      instance,
      rdsService,
      "DeleteDBInstance",
      {
        DBInstanceIdentifier: identifier,
        SkipFinalSnapshot: false,
        FinalDBSnapshotIdentifier: deletion.finalSnapshot,
      },
    )
  },

  /** Stops a DB instance; RDS keeps its endpoint. */
  stopDbInstance: (instance: string, identifier: string) =>
    sdkCall<RDS.StopDBInstanceMessage, RDS.StopDBInstanceResult>(
      instance,
      rdsService,
      "StopDBInstance",
      { DBInstanceIdentifier: identifier },
    ),

  /** Starts a stopped DB instance. */
  startDbInstance: (instance: string, identifier: string) =>
    sdkCall<RDS.StartDBInstanceMessage, RDS.StartDBInstanceResult>(
      instance,
      rdsService,
      "StartDBInstance",
      { DBInstanceIdentifier: identifier },
    ),

  /** Reboots a DB instance, ending its sessions. */
  rebootDbInstance: (instance: string, identifier: string) =>
    sdkCall<RDS.RebootDBInstanceMessage, RDS.RebootDBInstanceResult>(
      instance,
      rdsService,
      "RebootDBInstance",
      { DBInstanceIdentifier: identifier },
    ),

  /** Every snapshot of one DB instance, manual and automated, newest first. */
  listSnapshots: async (instance: string, identifier: string): Promise<DbSnapshot[]> => {
    const snapshots: DbSnapshot[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<RDS.DescribeDBSnapshotsMessage, RDS.DBSnapshotMessage>(
        instance,
        rdsService,
        "DescribeDBSnapshots",
        { DBInstanceIdentifier: identifier, ...(marker ? { Marker: marker } : {}) },
      )
      snapshots.push(...(output.DBSnapshots ?? []).map(toDbSnapshot))
      marker = output.Marker ?? undefined
    } while (marker)
    return snapshots.sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))
  },

  /** Takes a manual snapshot of a DB instance. */
  createSnapshot: (instance: string, identifier: string, snapshot: string) =>
    sdkCall<RDS.CreateDBSnapshotMessage, RDS.CreateDBSnapshotResult>(
      instance,
      rdsService,
      "CreateDBSnapshot",
      { DBInstanceIdentifier: identifier, DBSnapshotIdentifier: snapshot },
    ),

  /** Deletes a manual snapshot. */
  deleteSnapshot: (instance: string, snapshot: string) =>
    sdkCall<RDS.DeleteDBSnapshotMessage, RDS.DeleteDBSnapshotResult>(
      instance,
      rdsService,
      "DeleteDBSnapshot",
      { DBSnapshotIdentifier: snapshot },
    ),

  /** Restores a snapshot to a new DB instance with its own identifier. */
  restoreSnapshot: (instance: string, snapshot: string, identifier: string) =>
    sdkCall<RDS.RestoreDBInstanceFromDBSnapshotMessage, RDS.RestoreDBInstanceFromDBSnapshotResult>(
      instance,
      rdsService,
      "RestoreDBInstanceFromDBSnapshot",
      {
        DBSnapshotIdentifier: snapshot,
        DBInstanceIdentifier: identifier,
      },
    ),

  /** The events of one DB instance over the last day, newest first. */
  /** A DB instance's log files, the last written first. */
  listLogFiles: async (instance: string, identifier: string): Promise<DbLogFile[]> => {
    const files: DbLogFile[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<RDS.DescribeDBLogFilesMessage, RDS.DescribeDBLogFilesResponse>(
        instance,
        rdsService,
        "DescribeDBLogFiles",
        { DBInstanceIdentifier: identifier, ...(marker ? { Marker: marker } : {}) },
      )
      for (const f of output.DescribeDBLogFiles ?? []) {
        files.push({ name: f.LogFileName ?? "", size: f.Size ?? 0, lastWritten: f.LastWritten })
      }
      marker = output.Marker ?? undefined
    } while (marker)
    return files.sort((a, b) => (b.lastWritten ?? 0) - (a.lastWritten ?? 0))
  },

  /** A log file's text, every portion of it (DownloadDBLogFilePortion, following its markers). */
  readLogFile: async (instance: string, identifier: string, name: string): Promise<string> => {
    let text = ""
    let marker: string | undefined
    let pending = true
    while (pending) {
      const output = await sdkCall<
        RDS.DownloadDBLogFilePortionMessage,
        RDS.DownloadDBLogFilePortionDetails
      >(instance, rdsService, "DownloadDBLogFilePortion", {
        DBInstanceIdentifier: identifier,
        LogFileName: name,
        ...(marker ? { Marker: marker } : {}),
      })
      text += output.LogFileData ?? ""
      pending = output.AdditionalDataPending === true && output.Marker !== marker
      marker = output.Marker ?? undefined
    }
    return text
  },

  listEvents: async (instance: string, identifier: string): Promise<DbEvent[]> => {
    const events: DbEvent[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<RDS.DescribeEventsMessage, RDS.EventsMessage>(
        instance,
        rdsService,
        "DescribeEvents",
        {
          SourceIdentifier: identifier,
          SourceType: "db-instance",
          Duration: 24 * 60,
          ...(marker ? { Marker: marker } : {}),
        },
      )
      for (const e of output.Events ?? []) events.push(toDbEvent(e))
      marker = output.Marker ?? undefined
    } while (marker)
    return events.sort((a, b) => b.date.localeCompare(a.date))
  },
}
