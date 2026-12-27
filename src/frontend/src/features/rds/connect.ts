// A DB instance's connection details as a person pastes them: the URI with
// its password filled in, an environment block for the engine's own client
// and for DATABASE_URL, and the password read from an RDS-managed secret.
// Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { DbInstance } from "../../api/rds/client.ts"
import { dbConnectionUri } from "../../api/rds/map.ts"
import { exportLine } from "../../lib/shell.ts"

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
          exportLine("PGHOST", host),
          exportLine("PGPORT", port),
          exportLine("PGUSER", db.masterUsername),
          exportLine("PGDATABASE", db.databaseName ?? "postgres"),
          exportLine("PGSSLMODE", "require"),
          ...(password === undefined ? [] : [exportLine("PGPASSWORD", password)]),
        ]
      : [
          exportLine("MYSQL_HOST", host),
          exportLine("MYSQL_TCP_PORT", port),
          exportLine("MYSQL_USER", db.masterUsername),
          ...(password === undefined ? [] : [exportLine("MYSQL_PWD", password)]),
        ]
  lines.push(exportLine("DATABASE_URL", uriWithPassword(db, password)))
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
