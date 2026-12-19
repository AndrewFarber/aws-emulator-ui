// A DB instance's connection details as a person pastes them (features/rds/connect.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import type { DbInstance } from "../src/api/rds/client.ts"
import { envLines, passwordFromSecret, uriWithPassword } from "../src/features/rds/connect.ts"

const postgres: DbInstance = {
  identifier: "probe-db",
  arn: "arn:aws:rds:us-east-1:000000000000:db:probe-db",
  engine: "postgres",
  engineVersion: "16.4",
  instanceClass: "db.t3.micro",
  status: "available",
  storageGb: 20,
  endpointHost: "127.0.0.1",
  endpointPort: 43287,
  masterUsername: "postgres",
  databaseName: "app",
  securityGroups: [],
  publiclyAccessible: false,
  deletionProtection: false,
  backupRetentionDays: 1,
  pendingChanges: [],
}

test("the URI gets the password, encoded, or keeps its placeholder", () => {
  assert.equal(
    uriWithPassword(postgres, "p@ss:w/rd"),
    "postgresql://postgres:p%40ss%3Aw%2Frd@127.0.0.1:43287/app?sslmode=require",
  )
  assert.match(uriWithPassword(postgres, undefined), /:<password>@/)
})

test("PG* lines for psql, and DATABASE_URL; the password only when known", () => {
  const lines = envLines(postgres, "it's")
  assert.match(lines, /^export PGHOST=127\.0\.0\.1$/m)
  assert.match(lines, /^export PGPORT=43287$/m)
  assert.match(lines, /^export PGDATABASE=app$/m)
  assert.match(lines, /^export PGPASSWORD='it'\\''s'$/m)
  assert.match(lines, /^export DATABASE_URL='postgresql:\/\/postgres:it%27s@/m)
  assert.doesNotMatch(envLines(postgres, undefined), /PGPASSWORD/)
})

test("MYSQL_* lines for a MySQL DB instance", () => {
  const lines = envLines({ ...postgres, engine: "mysql" }, "pw")
  assert.match(lines, /^export MYSQL_HOST=127\.0\.0\.1$/m)
  assert.match(lines, /^export MYSQL_PWD='pw'$/m)
  assert.match(lines, /^export DATABASE_URL='mysql:\/\//m)
})

test("an RDS-managed secret's password", () => {
  assert.equal(passwordFromSecret('{"username":"postgres","password":"s3cret"}'), "s3cret")
  assert.equal(passwordFromSecret("not json"), undefined)
  assert.equal(passwordFromSecret(undefined), undefined)
})
