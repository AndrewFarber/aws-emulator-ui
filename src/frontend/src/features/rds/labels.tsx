import type { DbInstance, DbSnapshot, RdsEngine } from "@/api/rds/client"
import { Badge } from "@/components/ui/badge"

/** Each engine's name, as people know it. */
export const engineNames: Record<RdsEngine, string> = {
  postgres: "PostgreSQL",
  mysql: "MySQL",
  mariadb: "MariaDB",
}

/** The master user each engine's create form starts with. */
export const defaultMasterUsernames: Record<RdsEngine, string> = {
  postgres: "postgres",
  mysql: "admin",
  mariadb: "admin",
}

/** A DB instance's engine and version, such as "PostgreSQL 18.3". */
export function engineLabel(db: { engine: string; engineVersion: string }): string {
  const name = engineNames[db.engine as RdsEngine] ?? db.engine
  return `${name} ${db.engineVersion}`.trim()
}

/** Statuses that mean the DB instance needs attention. */
const troubleStatuses = ["failed", "storage-full", "restore-error"]

/** A DB instance's status, as RDS words it: available, creating, stopped and so on. */
export function DbStatusBadge({ db }: { db: DbInstance }) {
  const trouble = troubleStatuses.includes(db.status) || db.status.startsWith("incompatible")
  if (trouble) {
    return <Badge variant="destructive">{db.status}</Badge>
  }
  if (db.status === "available") {
    return <Badge variant="outline">{db.status}</Badge>
  }
  return <Badge variant="secondary">{db.status || "unknown"}</Badge>
}

/** A snapshot's status: available, creating, failed. */
export function SnapshotStatusBadge({ snapshot }: { snapshot: DbSnapshot }) {
  if (snapshot.status === "failed") {
    return <Badge variant="destructive">{snapshot.status}</Badge>
  }
  if (snapshot.status === "available") {
    return <Badge variant="outline">{snapshot.status}</Badge>
  }
  return <Badge variant="secondary">{snapshot.status || "unknown"}</Badge>
}

/** A DB instance's endpoint as host:port, or a dash before it has one. */
export function endpointLabel(db: DbInstance): string {
  if (!db.endpointHost) return "—"
  return `${db.endpointHost}:${db.endpointPort ?? ""}`
}
