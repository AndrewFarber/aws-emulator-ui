// EventBridge Scheduler: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { iam } from "../iam/client"
import { iamKeys } from "../iam/queries"
import { useChange } from "../queries"
import { type ScheduleForm, scheduler, schedulerRole } from "./client"
import type { Schedule } from "./map"
import type { TargetKind } from "./targets"

const schedulerKeys = {
  all: (where: RegionParams) => ["scheduler", where] as const,
  schedules: (where: RegionParams) => ["scheduler", where, "schedules"] as const,
  schedule: (where: RegionParams, group: string, name: string) =>
    ["scheduler", where, "schedule", group, name] as const,
  groups: (where: RegionParams) => ["scheduler", where, "groups"] as const,
}

/**
 * Every schedule, read again every 30 s: a one-time schedule that deletes
 * itself after it runs leaves the list on its own.
 */
export function useSchedules(where: RegionParams) {
  return useQuery({
    queryKey: schedulerKeys.schedules(where),
    queryFn: () => scheduler.schedules(where),
    refetchInterval: 30_000,
  })
}

export function useSchedule(where: RegionParams, group: string, name: string) {
  return useQuery({
    queryKey: schedulerKeys.schedule(where, group, name),
    queryFn: () => scheduler.schedule(where, group, name),
    retry: false,
  })
}

export function useGroups(where: RegionParams) {
  return useQuery({
    queryKey: schedulerKeys.groups(where),
    queryFn: () => scheduler.groups(where),
  })
}

/** What a change to schedules makes stale: all of them, and the groups. */
function useChanged(where: RegionParams) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: schedulerKeys.all(where) })
}

export function useSaveSchedule(where: RegionParams, editing: boolean) {
  const changed = useChanged(where)
  return useMutation({
    mutationFn: (form: ScheduleForm) =>
      editing ? scheduler.update(where, form) : scheduler.create(where, form),
    onSettled: changed,
  })
}

export function useSetState(where: RegionParams) {
  const changed = useChanged(where)
  return useMutation({
    mutationFn: ({ group, name, enabled }: { group: string; name: string; enabled: boolean }) =>
      scheduler.setState(where, group, name, enabled),
    onSettled: changed,
  })
}

export function useDeleteSchedule(where: RegionParams) {
  const changed = useChanged(where)
  return useMutation({
    mutationFn: ({ group, name }: { group: string; name: string }) =>
      scheduler.delete(where, group, name),
    onSettled: changed,
  })
}

export function useCreateGroup(where: RegionParams) {
  const changed = useChanged(where)
  return useMutation({
    mutationFn: (name: string) => scheduler.createGroup(where, name),
    onSettled: changed,
  })
}

export function useDeleteGroup(where: RegionParams) {
  const changed = useChanged(where)
  return useMutation({
    mutationFn: (name: string) => scheduler.deleteGroup(where, name),
    onSettled: changed,
  })
}

/** Calls a schedule's target now with its input. */
export function useRunNow(where: RegionParams) {
  return useMutation({
    mutationFn: ({ schedule, target }: { schedule: Schedule; target: TargetKind }) =>
      scheduler.runNow(where, schedule, target),
  })
}

/** What a schedule can target, for the form's picker. */
export function useCandidates(where: RegionParams, enabled: boolean) {
  return useQuery({
    queryKey: [...schedulerKeys.all(where), "candidates"] as const,
    queryFn: () => scheduler.candidates(where),
    enabled,
  })
}

/** Every IAM role, for picking a schedule's role. */
export function useRoles(where: RegionParams, enabled: boolean) {
  return useQuery({
    queryKey: [...schedulerKeys.all(where), "roles"] as const,
    queryFn: () => iam.listRoles(where),
    enabled,
  })
}

export function useCreateRole(where: RegionParams) {
  return useChange(
    () => iam.createServiceRole(where, schedulerRole),
    [...schedulerKeys.all(where), "roles"],
    iamKeys.all(where),
  )
}
