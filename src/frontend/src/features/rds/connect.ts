// A DB instance's connection details as a person pastes them: the URI with
// its password filled in, an environment block for the engine's own client
// and for DATABASE_URL, and the password read from an RDS-managed secret.
// Plain functions, no React, so `just test-web` tests them under plain Node.

import type { DbInstance } from "../../api/rds/client.ts"
import { dbConnectionUri } from "../../api/rds/map.ts"

/** The connection URI with the password filled in, or its placeholder when it isn't known. */
export function uriWithPassword(db: DbInstance, password: string | undefined): string {
  const uri = dbConnectionUri(db)
  if (password === undefined) return uri
  // encodeURIComponent leaves quotes alone; a quote would end the shell line DATABASE_URL sits in.
  const encoded = encodeURIComponent(password).replace(/'/g, "%27")
  return uri.replace(":<password>@", `:${encoded}@`)
}

/** Export lines for the engine's client (PG* for psql, MYSQL_* for mysql) and DATABASE_URL. */
export function envLines(db: DbInstance, password: string | undefined): string {
  const host = db.endpointHost ?? "<host>"
  const port = String(db.endpointPort ?? "<port>")
  const lines =
    db.engine === "postgres"
      ? [
          `export PGHOST=${host}`,
          `export PGPORT=${port}`,
          `export PGUSER=${db.masterUsername}`,
          `export PGDATABASE=${db.databaseName ?? "postgres"}`,
          "export PGSSLMODE=require",
          ...(password === undefined
            ? []
            : [`export PGPASSWORD='${password.replace(/'/g, "'\\''")}'`]),
        ]
      : [
          `export MYSQL_HOST=${host}`,
          `export MYSQL_TCP_PORT=${port}`,
          `export MYSQL_USER=${db.masterUsername}`,
          ...(password === undefined
            ? []
            : [`export MYSQL_PWD='${password.replace(/'/g, "'\\''")}'`]),
        ]
  lines.push(`export DATABASE_URL='${uriWithPassword(db, password)}'`)
  return `${lines.join("\n")}\n`
}

/** The password in an RDS-managed secret's value ({"username", "password"}), if it holds one. */
export function passwordFromSecret(text: string | undefined): string | undefined {
  if (!text) return undefined
  try {
    const parsed = JSON.parse(text) as { password?: unknown }
    return typeof parsed.password === "string" ? parsed.password : undefined
  } catch {
    return undefined
  }
}
