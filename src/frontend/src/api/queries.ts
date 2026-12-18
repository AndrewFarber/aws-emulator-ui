// TanStack Query hooks for the engine, its instances and their catalogs, and the
// shared query keys; each service's hooks are in <service>/queries.ts.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { engine, services } from "./client"
import type { InstanceStatus } from "./types"

export const keys = {
  instances: ["instances"] as const,
  hello: ["hello"] as const,
  services: (instance: string) => ["services", instance] as const,
  serviceList: (instance: string) => ["services", instance, "list"] as const,
  service: (instance: string, service: string) => ["services", instance, service] as const,
  shapes: (instance: string, service: string, ids: string[]) =>
    ["services", instance, service, "shapes", ...ids] as const,
  buckets: (instance: string) => ["s3", instance, "buckets"] as const,
  bucket: (instance: string, bucket: string) => ["s3", instance, "objects", bucket] as const,
  objects: (instance: string, bucket: string, prefix: string) =>
    ["s3", instance, "objects", bucket, prefix] as const,
}

/** Whether an instance's process is changing state, so status should poll fast. */
function changing(instance: InstanceStatus): boolean {
  const state = instance.process?.state
  return state === "starting" || state === "stopping"
}

/** Every instance the engine knows, polled: fast while one is starting or stopping. */
export function useInstances() {
  return useQuery({
    queryKey: keys.instances,
    queryFn: engine.listInstances,
    refetchInterval: (q) => (q.state.data?.some(changing) ? 500 : 5_000),
  })
}

/** What the engine offers: its products, and whether each can be started here. */
export function useHello() {
  return useQuery({
    queryKey: keys.hello,
    queryFn: engine.hello,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useStartInstance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (port: number) => engine.startInstance(port),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.instances }),
  })
}

export function useStopInstance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: engine.stopInstance,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.instances }),
  })
}

export function useForgetInstance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: engine.forgetInstance,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.instances }),
  })
}

/** Each service's coverage counts, for the instance's release. */
export function useServices(instance: string) {
  return useQuery({
    queryKey: keys.serviceList(instance),
    queryFn: () => services.list(instance),
  })
}

/** Every operation of a service, with its coverage and docs. */
export function useServiceDescription(instance: string, service: string) {
  return useQuery({
    queryKey: keys.service(instance, service),
    queryFn: () => services.describe(instance, service),
  })
}

/** Shapes from the instance's catalog, with every shape they reach. */
export function useShapes(instance: string, service: string, ids: string[]) {
  return useQuery({
    queryKey: keys.shapes(instance, service, ids),
    queryFn: () => services.shapes(instance, service, ids),
    enabled: ids.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** Calls an operation. Coverage comes from the catalog only, so a call never changes it. */
export function useCallOperation(instance: string, service: string) {
  return useMutation({
    mutationFn: ({ operation, input }: { operation: string; input: unknown }) =>
      services.call(instance, service, operation, input),
  })
}
