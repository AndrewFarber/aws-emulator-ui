// ECS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { logs } from "../cloudwatchlogs/client"
import type { ECS, Jsonified } from "../sdk"
import { ecs, type TaskRun } from "./client"
import { taskChanging } from "./map"

const ecsKeys = {
  all: (instance: string) => ["ecs", instance] as const,
  clusters: (instance: string) => ["ecs", instance, "clusters"] as const,
  cluster: (instance: string, name: string) => ["ecs", instance, "cluster", name] as const,
  services: (instance: string, name: string) => ["ecs", instance, "services", name] as const,
  tasks: (instance: string, name: string) => ["ecs", instance, "tasks", name] as const,
  task: (instance: string, name: string, id: string) =>
    ["ecs", instance, "task", name, id] as const,
  families: (instance: string) => ["ecs", instance, "families"] as const,
  revisions: (instance: string, family: string) => ["ecs", instance, "revisions", family] as const,
  revision: (instance: string, arn: string) => ["ecs", instance, "revision", arn] as const,
}

/** How often a cluster's services and tasks, and a task on its way, are read again. */
const pollMs = 3_000

export function useClusters(instance: string) {
  return useQuery({
    queryKey: ecsKeys.clusters(instance),
    queryFn: () => ecs.listClusters(instance),
  })
}

export function useCluster(instance: string, name: string) {
  return useQuery({
    queryKey: ecsKeys.cluster(instance, name),
    queryFn: () => ecs.describeCluster(instance, name),
    refetchInterval: pollMs,
  })
}

export function useServices(instance: string, cluster: string) {
  return useQuery({
    queryKey: ecsKeys.services(instance, cluster),
    queryFn: () => ecs.services(instance, cluster),
    refetchInterval: pollMs,
  })
}

/** A cluster's tasks, running and stopped, read again every 3 s. */
export function useTasks(instance: string, cluster: string) {
  return useQuery({
    queryKey: ecsKeys.tasks(instance, cluster),
    queryFn: () => ecs.tasks(instance, cluster),
    refetchInterval: pollMs,
  })
}

/** A task, read again every 3 s until it has stopped. */
export function useTask(instance: string, cluster: string, id: string) {
  return useQuery({
    queryKey: ecsKeys.task(instance, cluster, id),
    queryFn: () => ecs.describeTask(instance, cluster, id),
    refetchInterval: (q) => (q.state.data && !taskChanging(q.state.data) ? false : pollMs),
  })
}

/** A container's log events for one task, read again while it runs. */
export function useTaskLogs(
  instance: string,
  group: string,
  stream: string | undefined,
  running: boolean,
) {
  return useQuery({
    queryKey: [...ecsKeys.all(instance), "logs", group, stream] as const,
    queryFn: () => logs.getLogEvents(instance, group, stream ?? ""),
    enabled: stream !== undefined,
    refetchInterval: running ? pollMs : false,
    retry: false,
  })
}

/** What a change in a cluster makes stale: its services, tasks and counts. */
function useClusterChanged(instance: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ecsKeys.all(instance) })
}

export function useCreateCluster(instance: string) {
  const changed = useClusterChanged(instance)
  return useMutation({
    mutationFn: (name: string) => ecs.createCluster(instance, name),
    onSettled: changed,
  })
}

export function useDeleteCluster(instance: string) {
  const changed = useClusterChanged(instance)
  return useMutation({
    mutationFn: (name: string) => ecs.deleteCluster(instance, name),
    onSettled: changed,
  })
}

export function useUpdateService(instance: string, cluster: string) {
  const changed = useClusterChanged(instance)
  return useMutation({
    mutationFn: ({
      name,
      change,
    }: {
      name: string
      change: { desired: number } | { forceNewDeployment: true }
    }) => ecs.updateService(instance, cluster, name, change),
    onSettled: changed,
  })
}

export function useDeleteService(instance: string, cluster: string) {
  const changed = useClusterChanged(instance)
  return useMutation({
    mutationFn: (name: string) => ecs.deleteService(instance, cluster, name),
    onSettled: changed,
  })
}

export function useRunTask(instance: string) {
  const changed = useClusterChanged(instance)
  return useMutation({
    mutationFn: (run: TaskRun) => ecs.runTask(instance, run),
    onSettled: changed,
  })
}

export function useStopTask(instance: string, cluster: string) {
  const changed = useClusterChanged(instance)
  return useMutation({
    mutationFn: (id: string) => ecs.stopTask(instance, cluster, id),
    onSettled: changed,
  })
}

export function useSubnets(instance: string) {
  return useQuery({
    queryKey: [...ecsKeys.all(instance), "subnets"] as const,
    queryFn: () => ecs.subnets(instance),
    staleTime: 60_000,
  })
}

export function useFamilies(instance: string) {
  return useQuery({ queryKey: ecsKeys.families(instance), queryFn: () => ecs.families(instance) })
}

export function useRevisions(instance: string, family: string | undefined) {
  return useQuery({
    queryKey: ecsKeys.revisions(instance, family ?? ""),
    queryFn: () => ecs.revisions(instance, family ?? ""),
    enabled: family !== undefined,
  })
}

export function useRevision(instance: string, arn: string | undefined) {
  return useQuery({
    queryKey: ecsKeys.revision(instance, arn ?? ""),
    queryFn: () => ecs.revision(instance, arn ?? ""),
    enabled: arn !== undefined,
  })
}

export function useRegister(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Jsonified<ECS.RegisterTaskDefinitionRequest>) =>
      ecs.register(instance, input),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: [...ecsKeys.all(instance), "revisions"] }),
        qc.invalidateQueries({ queryKey: ecsKeys.families(instance) }),
      ]),
  })
}

export function useDeregister(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => ecs.deregister(instance, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: ecsKeys.all(instance) }),
  })
}
