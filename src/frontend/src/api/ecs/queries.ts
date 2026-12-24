// ECS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { logs } from "../cloudwatchlogs/client"
import { useChange } from "../queries"
import type { ECS, Jsonified } from "../sdk"
import { ecs, type TaskRun } from "./client"
import { taskChanging } from "./map"

const ecsKeys = {
  all: (where: RegionParams) => ["ecs", where] as const,
  clusters: (where: RegionParams) => ["ecs", where, "clusters"] as const,
  cluster: (where: RegionParams, name: string) => ["ecs", where, "cluster", name] as const,
  services: (where: RegionParams, name: string) => ["ecs", where, "services", name] as const,
  tasks: (where: RegionParams, name: string) => ["ecs", where, "tasks", name] as const,
  task: (where: RegionParams, name: string, id: string) =>
    ["ecs", where, "task", name, id] as const,
  families: (where: RegionParams) => ["ecs", where, "families"] as const,
  revisions: (where: RegionParams, family: string) => ["ecs", where, "revisions", family] as const,
  revision: (where: RegionParams, arn: string) => ["ecs", where, "revision", arn] as const,
}

/** How often a cluster's services and tasks, and a task on its way, are read again. */
const pollMs = 3_000

export function useClusters(where: RegionParams) {
  return useQuery({
    queryKey: ecsKeys.clusters(where),
    queryFn: () => ecs.listClusters(where),
  })
}

export function useCluster(where: RegionParams, name: string) {
  return useQuery({
    queryKey: ecsKeys.cluster(where, name),
    queryFn: () => ecs.describeCluster(where, name),
    refetchInterval: pollMs,
  })
}

export function useServices(where: RegionParams, cluster: string) {
  return useQuery({
    queryKey: ecsKeys.services(where, cluster),
    queryFn: () => ecs.services(where, cluster),
    refetchInterval: pollMs,
  })
}

/** A cluster's tasks, running and stopped, read again every 3 s. */
export function useTasks(where: RegionParams, cluster: string) {
  return useQuery({
    queryKey: ecsKeys.tasks(where, cluster),
    queryFn: () => ecs.tasks(where, cluster),
    refetchInterval: pollMs,
  })
}

/** A task, read again every 3 s until it has stopped. */
export function useTask(where: RegionParams, cluster: string, id: string) {
  return useQuery({
    queryKey: ecsKeys.task(where, cluster, id),
    queryFn: () => ecs.describeTask(where, cluster, id),
    refetchInterval: (q) => (q.state.data && !taskChanging(q.state.data) ? false : pollMs),
  })
}

/** A container's log events for one task, read again while it runs. */
export function useTaskLogs(
  where: RegionParams,
  group: string,
  stream: string | undefined,
  running: boolean,
) {
  return useQuery({
    queryKey: [...ecsKeys.all(where), "logs", group, stream] as const,
    queryFn: () => logs.getLogEvents(where, group, stream ?? ""),
    enabled: stream !== undefined,
    refetchInterval: running ? pollMs : false,
    retry: false,
  })
}

/** What a change in a cluster makes stale: its services, tasks and counts. */
function useClusterChanged(where: RegionParams) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ecsKeys.all(where) })
}

export function useCreateCluster(where: RegionParams) {
  const changed = useClusterChanged(where)
  return useMutation({
    mutationFn: (name: string) => ecs.createCluster(where, name),
    onSettled: changed,
  })
}

export function useDeleteCluster(where: RegionParams) {
  const changed = useClusterChanged(where)
  return useMutation({
    mutationFn: (name: string) => ecs.deleteCluster(where, name),
    onSettled: changed,
  })
}

export function useUpdateService(where: RegionParams, cluster: string) {
  const changed = useClusterChanged(where)
  return useMutation({
    mutationFn: ({
      name,
      change,
    }: {
      name: string
      change: { desired: number } | { forceNewDeployment: true }
    }) => ecs.updateService(where, cluster, name, change),
    onSettled: changed,
  })
}

export function useDeleteService(where: RegionParams, cluster: string) {
  const changed = useClusterChanged(where)
  return useMutation({
    mutationFn: (name: string) => ecs.deleteService(where, cluster, name),
    onSettled: changed,
  })
}

export function useRunTask(where: RegionParams) {
  const changed = useClusterChanged(where)
  return useMutation({
    mutationFn: (run: TaskRun) => ecs.runTask(where, run),
    onSettled: changed,
  })
}

export function useStopTask(where: RegionParams, cluster: string) {
  const changed = useClusterChanged(where)
  return useMutation({
    mutationFn: (id: string) => ecs.stopTask(where, cluster, id),
    onSettled: changed,
  })
}

export function useSubnets(where: RegionParams) {
  return useQuery({
    queryKey: [...ecsKeys.all(where), "subnets"] as const,
    queryFn: () => ecs.subnets(where),
    staleTime: 60_000,
  })
}

export function useFamilies(where: RegionParams) {
  return useQuery({ queryKey: ecsKeys.families(where), queryFn: () => ecs.families(where) })
}

export function useRevisions(where: RegionParams, family: string | undefined) {
  return useQuery({
    queryKey: ecsKeys.revisions(where, family ?? ""),
    queryFn: () => ecs.revisions(where, family ?? ""),
    enabled: family !== undefined,
  })
}

export function useRevision(where: RegionParams, arn: string | undefined) {
  return useQuery({
    queryKey: ecsKeys.revision(where, arn ?? ""),
    queryFn: () => ecs.revision(where, arn ?? ""),
    enabled: arn !== undefined,
  })
}

export function useRegister(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Jsonified<ECS.RegisterTaskDefinitionRequest>) => ecs.register(where, input),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: [...ecsKeys.all(where), "revisions"] }),
        qc.invalidateQueries({ queryKey: ecsKeys.families(where) }),
      ]),
  })
}

export function useDeregister(where: RegionParams) {
  return useChange((arn: string) => ecs.deregister(where, arn), ecsKeys.all(where))
}
