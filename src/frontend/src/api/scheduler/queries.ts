// EventBridge Scheduler: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { iam } from "../iam/client"
import { iamKeys } from "../iam/queries"
import { useChange } from "../queries"
import { type ScheduleForm, scheduler, schedulerRole } from "./client"
import type { Schedule } from "./map"
import type { TargetKind } from "./targets"

const schedulerKeys = {
  all: (instance: string) => ["scheduler", instance] as const,
  schedules: (instance: string) => ["scheduler", instance, "schedules"] as const,
  schedule: (instance: string, group: string, name: string) =>
    ["scheduler", instance, "schedule", group, name] as const,
  groups: (instance: string) => ["scheduler", instance, "groups"] as const,
}

/**
 * Every schedule, read again every 30 s: a one-time schedule that deletes
 * itself after it runs leaves the list on its own.
 */
export function useSchedules(instance: string) {
  return useQuery({
    queryKey: schedulerKeys.schedules(instance),
    queryFn: () => scheduler.schedules(instance),
    refetchInterval: 30_000,
  })
}

export function useSchedule(instance: string, group: string, name: string) {
  return useQuery({
    queryKey: schedulerKeys.schedule(instance, group, name),
    queryFn: () => scheduler.schedule(instance, group, name),
    retry: false,
  })
}

export function useGroups(instance: string) {
  return useQuery({
    queryKey: schedulerKeys.groups(instance),
    queryFn: () => scheduler.groups(instance),
  })
}

/** What a change to schedules makes stale: all of them, and the groups. */
function useChanged(instance: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: schedulerKeys.all(instance) })
}

export function useSaveSchedule(instance: string, editing: boolean) {
  const changed = useChanged(instance)
  return useMutation({
    mutationFn: (form: ScheduleForm) =>
      editing ? scheduler.update(instance, form) : scheduler.create(instance, form),
    onSettled: changed,
  })
}

export function useSetState(instance: string) {
  const changed = useChanged(instance)
  return useMutation({
    mutationFn: ({ group, name, enabled }: { group: string; name: string; enabled: boolean }) =>
      scheduler.setState(instance, group, name, enabled),
    onSettled: changed,
  })
}

export function useDeleteSchedule(instance: string) {
  const changed = useChanged(instance)
  return useMutation({
    mutationFn: ({ group, name }: { group: string; name: string }) =>
      scheduler.delete(instance, group, name),
    onSettled: changed,
  })
}

export function useCreateGroup(instance: string) {
  const changed = useChanged(instance)
  return useMutation({
    mutationFn: (name: string) => scheduler.createGroup(instance, name),
    onSettled: changed,
  })
}

export function useDeleteGroup(instance: string) {
  const changed = useChanged(instance)
  return useMutation({
    mutationFn: (name: string) => scheduler.deleteGroup(instance, name),
    onSettled: changed,
  })
}

/** Calls a schedule's target now with its input. */
export function useRunNow(instance: string) {
  return useMutation({
    mutationFn: ({ schedule, target }: { schedule: Schedule; target: TargetKind }) =>
      scheduler.runNow(instance, schedule, target),
  })
}

/** What a schedule can target, for the form's picker. */
export function useCandidates(instance: string, enabled: boolean) {
  return useQuery({
    queryKey: [...schedulerKeys.all(instance), "candidates"] as const,
    queryFn: () => scheduler.candidates(instance),
    enabled,
  })
}

/** Every IAM role, for picking a schedule's role. */
export function useRoles(instance: string, enabled: boolean) {
  return useQuery({
    queryKey: [...schedulerKeys.all(instance), "roles"] as const,
    queryFn: () => iam.listRoles(instance),
    enabled,
  })
}

export function useCreateRole(instance: string) {
  return useChange(
    () => iam.createServiceRole(instance, schedulerRole),
    [...schedulerKeys.all(instance), "roles"],
    iamKeys.all(instance),
  )
}
