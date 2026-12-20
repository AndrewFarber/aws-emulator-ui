// RDS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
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
  all: (instance: string) => ["rds", instance] as const,
  databases: (instance: string) => ["rds", instance, "databases"] as const,
  database: (instance: string, identifier: string) =>
    ["rds", instance, "database", identifier] as const,
  snapshots: (instance: string, identifier: string) =>
    ["rds", instance, "database", identifier, "snapshots"] as const,
  logFiles: (instance: string, identifier: string) =>
    ["rds", instance, "database", identifier, "log-files"] as const,
  logFile: (instance: string, identifier: string, name: string) =>
    ["rds", instance, "database", identifier, "log-file", name] as const,
  events: (instance: string, identifier: string) =>
    ["rds", instance, "database", identifier, "events"] as const,
  engineVersions: (instance: string, engine: RdsEngine) =>
    ["rds", instance, "engine-versions", engine] as const,
}

/** How often to look again while a DB instance or snapshot is changing state. */
const rdsSettlingPollMs = 1_000

/** Every DB instance on an instance; polled while any of them is changing state. */
export function useDbInstances(instance: string) {
  return useQuery({
    queryKey: rdsKeys.databases(instance),
    queryFn: () => rds.listDbInstances(instance),
    refetchInterval: (q) => (q.state.data?.some(dbIsSettling) ? rdsSettlingPollMs : false),
  })
}

/** One DB instance; polled while it's changing state. */
export function useDbInstance(instance: string, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.database(instance, identifier),
    queryFn: () => rds.getDbInstance(instance, identifier),
    refetchInterval: (q) =>
      q.state.data && dbIsSettling(q.state.data) ? rdsSettlingPollMs : false,
  })
}

/** An engine's versions, newest first. */
export function useDbEngineVersions(instance: string, engine: RdsEngine) {
  return useQuery({
    queryKey: rdsKeys.engineVersions(instance, engine),
    queryFn: () => rds.listEngineVersions(instance, engine),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** One DB instance's snapshots; polled while any is being taken. */
export function useDbSnapshots(instance: string, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.snapshots(instance, identifier),
    queryFn: () => rds.listSnapshots(instance, identifier),
    refetchInterval: (q) => (q.state.data?.some(dbSnapshotIsSettling) ? rdsSettlingPollMs : 10_000),
  })
}

/** One DB instance's events over the last day. */
export function useDbEvents(instance: string, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.events(instance, identifier),
    queryFn: () => rds.listEvents(instance, identifier),
    refetchInterval: 5_000,
  })
}

/** A DB instance's log files. */
export function useDbLogFiles(instance: string, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.logFiles(instance, identifier),
    queryFn: () => rds.listLogFiles(instance, identifier),
  })
}

/** A log file's text; followed, it is read again every few seconds. */
export function useDbLogFile(
  instance: string,
  identifier: string,
  name: string | undefined,
  follow: boolean,
) {
  return useQuery({
    queryKey: rdsKeys.logFile(instance, identifier, name ?? ""),
    queryFn: () => rds.readLogFile(instance, identifier, name ?? ""),
    enabled: name !== undefined,
    refetchInterval: follow ? 3_000 : false,
  })
}

/** Any change in RDS refreshes every RDS query of the instance. */
function useRdsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: rdsKeys.all(instance) }),
  })
}

/**
 * Creates a DB instance. Its variables can hold a typed password, so gcTime 0
 * drops them as soon as the form resets the mutation or unmounts.
 */
export function useCreateDbInstance(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (db: DbNewInstance) => rds.createDbInstance(instance, db),
    onSettled: () => qc.invalidateQueries({ queryKey: rdsKeys.all(instance) }),
    gcTime: 0,
  })
}

/** Modifies a DB instance. */
export function useModifyDbInstance(instance: string, identifier: string) {
  return useRdsMutation(instance, (change: DbModification) =>
    rds.modifyDbInstance(instance, identifier, change),
  )
}

/** Turns a DB instance's deletion protection off at once. */
export function useTurnOffDeletionProtection(instance: string) {
  return useRdsMutation(instance, (identifier: string) =>
    rds.turnOffDeletionProtection(instance, identifier),
  )
}

/** Deletes a DB instance, with or without a final snapshot. */
export function useDeleteDbInstance(instance: string) {
  return useRdsMutation(
    instance,
    ({ identifier, deletion }: { identifier: string; deletion: DbDeletion }) =>
      rds.deleteDbInstance(instance, identifier, deletion),
  )
}

/** Stops a DB instance. */
export function useStopDbInstance(instance: string) {
  return useRdsMutation(instance, (identifier: string) => rds.stopDbInstance(instance, identifier))
}

/** Starts a stopped DB instance. */
export function useStartDbInstance(instance: string) {
  return useRdsMutation(instance, (identifier: string) => rds.startDbInstance(instance, identifier))
}

/** Reboots a DB instance. */
export function useRebootDbInstance(instance: string) {
  return useRdsMutation(instance, (identifier: string) =>
    rds.rebootDbInstance(instance, identifier),
  )
}

/** Takes a manual snapshot of a DB instance. */
export function useCreateDbSnapshot(instance: string, identifier: string) {
  return useRdsMutation(instance, (snapshot: string) =>
    rds.createSnapshot(instance, identifier, snapshot),
  )
}

/** Deletes a manual snapshot. */
export function useDeleteDbSnapshot(instance: string) {
  return useRdsMutation(instance, (snapshot: string) => rds.deleteSnapshot(instance, snapshot))
}

/** Restores a snapshot to a new DB instance. */
export function useRestoreDbSnapshot(instance: string) {
  return useRdsMutation(
    instance,
    ({ snapshot, identifier }: { snapshot: string; identifier: string }) =>
      rds.restoreSnapshot(instance, snapshot, identifier),
  )
}
