// RDS's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { DbInstance } from "../src/api/rds/client.ts"
import {
  dbClientCommand,
  dbConnectionUri,
  dbIsSettling,
  dbSnapshotIsSettling,
  toDbEvent,
  toDbInstance,
  toDbSnapshot,
} from "../src/api/rds/map.ts"
import type { Jsonified, RDS } from "../src/api/sdk.ts"

const recorded: Jsonified<RDS.DBInstance> = {
  DBInstanceIdentifier: "orders",
  DBInstanceArn: "arn:aws:rds:us-east-1:000000000000:db:orders",
  Engine: "postgres",
  EngineVersion: "16.3",
  DBInstanceClass: "db.t3.micro",
  DBInstanceStatus: "available",
  AllocatedStorage: 20,
  StorageType: "gp3",
  Endpoint: { Address: "127.0.0.1", Port: 45123 },
  MasterUsername: "app user",
  DBName: "orders",
  MasterUserSecret: {
    SecretArn: "arn:aws:secretsmanager:us-east-1:000000000000:secret:rds!db-1",
    SecretStatus: "active",
  },
  DBSubnetGroup: { DBSubnetGroupName: "default", VpcId: "vpc-0a1b2c3d" },
  VpcSecurityGroups: [{ VpcSecurityGroupId: "sg-0123", Status: "active" }, { Status: "active" }],
  AvailabilityZone: "us-east-1a",
  PubliclyAccessible: true,
  DeletionProtection: true,
  BackupRetentionPeriod: 7,
  InstanceCreateTime: "2026-12-01T10:00:00.000Z",
  PendingModifiedValues: {
    DBInstanceClass: "db.t3.small",
    AllocatedStorage: 50,
    EngineVersion: "",
  },
}

test("a DB instance keeps its endpoint, secret, network and settings", () => {
  assert.deepEqual(toDbInstance(recorded), {
    identifier: "orders",
    arn: "arn:aws:rds:us-east-1:000000000000:db:orders",
    engine: "postgres",
    engineVersion: "16.3",
    instanceClass: "db.t3.micro",
    status: "available",
    storageGb: 20,
    storageType: "gp3",
    endpointHost: "127.0.0.1",
    endpointPort: 45123,
    masterUsername: "app user",
    databaseName: "orders",
    masterSecretArn: "arn:aws:secretsmanager:us-east-1:000000000000:secret:rds!db-1",
    masterSecretStatus: "active",
    vpcId: "vpc-0a1b2c3d",
    subnetGroup: "default",
    securityGroups: ["sg-0123", ""],
    availabilityZone: "us-east-1a",
    publiclyAccessible: true,
    deletionProtection: true,
    backupRetentionDays: 7,
    created: "2026-12-01T10:00:00.000Z",
    // An empty pending value isn't a change.
    pendingChanges: ['DBInstanceClass: "db.t3.small"', "AllocatedStorage: 50"],
  })
})

test("a DB instance being created has no endpoint or other optional members yet", () => {
  assert.deepEqual(toDbInstance({ DBInstanceIdentifier: "new", DBInstanceStatus: "creating" }), {
    identifier: "new",
    arn: "",
    engine: "",
    engineVersion: "",
    instanceClass: "",
    status: "creating",
    storageGb: 0,
    storageType: undefined,
    endpointHost: undefined,
    endpointPort: undefined,
    masterUsername: "",
    databaseName: undefined,
    masterSecretArn: undefined,
    masterSecretStatus: undefined,
    vpcId: undefined,
    subnetGroup: undefined,
    securityGroups: [],
    availabilityZone: undefined,
    publiclyAccessible: false,
    deletionProtection: false,
    backupRetentionDays: 0,
    created: undefined,
    pendingChanges: [],
  })
})

test("a snapshot keeps its type, status, engine and progress", () => {
  const snapshot: Jsonified<RDS.DBSnapshot> = {
    DBSnapshotIdentifier: "orders-before-upgrade",
    DBSnapshotArn: "arn:aws:rds:us-east-1:000000000000:snapshot:orders-before-upgrade",
    SnapshotType: "manual",
    Status: "creating",
    SnapshotCreateTime: "2026-12-02T00:00:00.000Z",
    Engine: "postgres",
    EngineVersion: "16.3",
    AllocatedStorage: 20,
    PercentProgress: 40,
  }
  assert.deepEqual(toDbSnapshot(snapshot), {
    identifier: "orders-before-upgrade",
    arn: "arn:aws:rds:us-east-1:000000000000:snapshot:orders-before-upgrade",
    type: "manual",
    status: "creating",
    created: "2026-12-02T00:00:00.000Z",
    engine: "postgres",
    engineVersion: "16.3",
    storageGb: 20,
    progress: 40,
  })
  assert.deepEqual(toDbSnapshot({}), {
    identifier: "",
    arn: "",
    type: "",
    status: "",
    created: undefined,
    engine: "",
    engineVersion: "",
    storageGb: 0,
    progress: undefined,
  })
})

test("an event keeps its date, message and categories", () => {
  const event: Jsonified<RDS.Event> = {
    SourceIdentifier: "orders",
    SourceType: "db-instance",
    Date: "2026-12-01T10:05:00.000Z",
    Message: "DB instance created",
    EventCategories: ["creation"],
  }
  assert.deepEqual(toDbEvent(event), {
    date: "2026-12-01T10:05:00.000Z",
    message: "DB instance created",
    categories: ["creation"],
  })
  assert.deepEqual(toDbEvent({}), { date: "", message: "", categories: [] })
})

test("a DB instance is settling until its status is one that lasts", () => {
  const db = toDbInstance(recorded)
  assert.equal(dbIsSettling(db), false)
  assert.equal(dbIsSettling({ ...db, status: "stopped" }), false)
  assert.equal(dbIsSettling({ ...db, status: "modifying" }), true)
  assert.equal(dbIsSettling({ ...db, status: "creating" }), true)
})

test("a snapshot is settling until it's available or failed", () => {
  const snapshot = toDbSnapshot({ Status: "creating" })
  assert.equal(dbSnapshotIsSettling(snapshot), true)
  assert.equal(dbSnapshotIsSettling({ ...snapshot, status: "available" }), false)
  assert.equal(dbSnapshotIsSettling({ ...snapshot, status: "failed" }), false)
})

test("PostgreSQL connects with psql over TLS to the named database", () => {
  const db = toDbInstance(recorded)
  assert.equal(
    dbClientCommand(db),
    'psql "host=127.0.0.1 port=45123 user=app user dbname=orders sslmode=require"',
  )
  assert.equal(
    dbConnectionUri(db),
    "postgresql://app%20user:<password>@127.0.0.1:45123/orders?sslmode=require",
  )
})

test("PostgreSQL with no database named connects to postgres", () => {
  const db: DbInstance = { ...toDbInstance(recorded), databaseName: undefined }
  assert.match(dbClientCommand(db), /dbname=postgres /)
})

test("MySQL connects with mysql; with no database or endpoint, placeholders and nothing after", () => {
  const db: DbInstance = {
    ...toDbInstance(recorded),
    engine: "mysql",
    masterUsername: "admin",
    databaseName: undefined,
    endpointHost: undefined,
    endpointPort: undefined,
  }
  assert.equal(dbClientCommand(db), "mysql --host=<host> --port=<port> --user=admin --password")
  assert.equal(dbConnectionUri(db), "mysql://admin:<password>@<host>:<port>/")
})
