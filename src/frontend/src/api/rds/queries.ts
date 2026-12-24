// RDS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import {
  type DbDeletion,
  type DbModification,
  type DbNewInstance,
  dbIsSettling,
  dbSnapshotIsSettling,
  type RdsEngine,
  rds,
} from "./client"

const rdsKeys = {
  all: (where: RegionParams) => ["rds", where] as const,
  databases: (where: RegionParams) => ["rds", where, "databases"] as const,
  database: (where: RegionParams, identifier: string) =>
    ["rds", where, "database", identifier] as const,
  snapshots: (where: RegionParams, identifier: string) =>
    ["rds", where, "database", identifier, "snapshots"] as const,
  logFiles: (where: RegionParams, identifier: string) =>
    ["rds", where, "database", identifier, "log-files"] as const,
  logFile: (where: RegionParams, identifier: string, name: string) =>
    ["rds", where, "database", identifier, "log-file", name] as const,
  events: (where: RegionParams, identifier: string) =>
    ["rds", where, "database", identifier, "events"] as const,
  engineVersions: (where: RegionParams, engine: RdsEngine) =>
    ["rds", where, "engine-versions", engine] as const,
}

/** How often to look again while a DB instance or snapshot is changing state. */
const rdsSettlingPollMs = 1_000

/** Every DB instance on an instance; polled while any of them is changing state. */
export function useDbInstances(where: RegionParams) {
  return useQuery({
    queryKey: rdsKeys.databases(where),
    queryFn: () => rds.listDbInstances(where),
    refetchInterval: (q) => (q.state.data?.some(dbIsSettling) ? rdsSettlingPollMs : false),
  })
}

/** One DB instance; polled while it's changing state. */
export function useDbInstance(where: RegionParams, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.database(where, identifier),
    queryFn: () => rds.getDbInstance(where, identifier),
    refetchInterval: (q) =>
      q.state.data && dbIsSettling(q.state.data) ? rdsSettlingPollMs : false,
  })
}

/** An engine's versions, newest first. */
export function useDbEngineVersions(where: RegionParams, engine: RdsEngine) {
  return useQuery({
    queryKey: rdsKeys.engineVersions(where, engine),
    queryFn: () => rds.listEngineVersions(where, engine),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** One DB instance's snapshots; polled while any is being taken. */
export function useDbSnapshots(where: RegionParams, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.snapshots(where, identifier),
    queryFn: () => rds.listSnapshots(where, identifier),
    refetchInterval: (q) => (q.state.data?.some(dbSnapshotIsSettling) ? rdsSettlingPollMs : 10_000),
  })
}

/** One DB instance's events over the last day. */
export function useDbEvents(where: RegionParams, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.events(where, identifier),
    queryFn: () => rds.listEvents(where, identifier),
    refetchInterval: 5_000,
  })
}

/** A DB instance's log files. */
export function useDbLogFiles(where: RegionParams, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.logFiles(where, identifier),
    queryFn: () => rds.listLogFiles(where, identifier),
  })
}

/** A log file's text; followed, it is read again every few seconds. */
export function useDbLogFile(
  where: RegionParams,
  identifier: string,
  name: string | undefined,
  follow: boolean,
) {
  return useQuery({
    queryKey: rdsKeys.logFile(where, identifier, name ?? ""),
    queryFn: () => rds.readLogFile(where, identifier, name ?? ""),
    enabled: name !== undefined,
    refetchInterval: follow ? 3_000 : false,
  })
}

/**
 * Creates a DB instance. Its variables can hold a typed password, so gcTime 0
 * drops them as soon as the form resets the mutation or unmounts.
 */
export function useCreateDbInstance(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (db: DbNewInstance) => rds.createDbInstance(where, db),
    onSettled: () => qc.invalidateQueries({ queryKey: rdsKeys.all(where) }),
    gcTime: 0,
  })
}

/** Modifies a DB instance. */
export function useModifyDbInstance(where: RegionParams, identifier: string) {
  return useChange(
    (change: DbModification) => rds.modifyDbInstance(where, identifier, change),
    rdsKeys.all(where),
  )
}

/** Turns a DB instance's deletion protection off at once. */
export function useTurnOffDeletionProtection(where: RegionParams) {
  return useChange(
    (identifier: string) => rds.turnOffDeletionProtection(where, identifier),
    rdsKeys.all(where),
  )
}

/** Deletes a DB instance, with or without a final snapshot. */
export function useDeleteDbInstance(where: RegionParams) {
  return useChange(
    ({ identifier, deletion }: { identifier: string; deletion: DbDeletion }) =>
      rds.deleteDbInstance(where, identifier, deletion),
    rdsKeys.all(where),
  )
}

/** Stops a DB instance. */
export function useStopDbInstance(where: RegionParams) {
  return useChange(
    (identifier: string) => rds.stopDbInstance(where, identifier),
    rdsKeys.all(where),
  )
}

/** Starts a stopped DB instance. */
export function useStartDbInstance(where: RegionParams) {
  return useChange(
    (identifier: string) => rds.startDbInstance(where, identifier),
    rdsKeys.all(where),
  )
}

/** Reboots a DB instance. */
export function useRebootDbInstance(where: RegionParams) {
  return useChange(
    (identifier: string) => rds.rebootDbInstance(where, identifier),
    rdsKeys.all(where),
  )
}

/** Takes a manual snapshot of a DB instance. */
export function useCreateDbSnapshot(where: RegionParams, identifier: string) {
  return useChange(
    (snapshot: string) => rds.createSnapshot(where, identifier, snapshot),
    rdsKeys.all(where),
  )
}

/** Deletes a manual snapshot. */
export function useDeleteDbSnapshot(where: RegionParams) {
  return useChange((snapshot: string) => rds.deleteSnapshot(where, snapshot), rdsKeys.all(where))
}

/** Restores a snapshot to a new DB instance. */
export function useRestoreDbSnapshot(where: RegionParams) {
  return useChange(
    ({ snapshot, identifier }: { snapshot: string; identifier: string }) =>
      rds.restoreSnapshot(where, snapshot, identifier),
    rdsKeys.all(where),
  )
}
