// TanStack Query hooks for the engine, its instances and their catalogs, and the
// shared query keys; each service's hooks are in <service>/queries.ts.

import { type QueryKey, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { engine, services } from "./client"
import type { InstanceStatus } from "./types"

export const keys = {
  instances: ["instances"] as const,
  hello: ["hello"] as const,
  serviceList: (instance: string) => ["services", instance, "list"] as const,
  activeServices: (where: RegionParams) => ["services", where, "active"] as const,
  service: (instance: string, service: string) => ["services", instance, service] as const,
  shapes: (instance: string, service: string, ids: string[]) =>
    ["services", instance, service, "shapes", ...ids] as const,
}

/**
 * A change through the engine: runs mutationFn, then, whether it worked or
 * not, refreshes every query under the given keys, such as a service's
 * `all` key. mutateAsync resolves once those queries are refreshed.
 */
export function useChange<Variables, Result>(
  mutationFn: (variables: Variables) => Promise<Result>,
  ...stale: QueryKey[]
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => Promise.all(stale.map((queryKey) => qc.invalidateQueries({ queryKey }))),
  })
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

/** What the engine says about itself: its version, whether it can start instances here, … */
export function useHello() {
  return useQuery({
    queryKey: keys.hello,
    queryFn: engine.hello,
    staleTime: Number.POSITIVE_INFINITY,
    // While nothing here can start an instance, ask again: Docker Desktop is
    // often started after the app, and starting an instance should work then.
    refetchInterval: (query) => (query.state.data?.canManage === false ? 5000 : false),
  })
}

/**
 * Downloads a release's catalog. Once it's here, every instance of that
 * release uses it, so every query built on a catalog is refreshed.
 */
export function useDownloadCatalog() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (release: string) => engine.downloadCatalog(release),
    onSuccess: () => qc.invalidateQueries(),
  })
}

export function useStartInstance() {
  return useChange(engine.startInstance, keys.instances)
}

export function useStopInstance() {
  return useChange(engine.stopInstance, keys.instances)
}

export function useForgetInstance() {
  return useChange(engine.forgetInstance, keys.instances)
}

/** Each service's coverage counts, for the instance's release. */
export function useServices(instance: string) {
  return useQuery({
    queryKey: keys.serviceList(instance),
    queryFn: () => services.list(instance),
  })
}

/**
 * The instance's active services in its region, from its CloudTrail event
 * history (ontology rules 14 and 16). Read when the page opens and when the person refreshes, not
 * polled: the engine reads every page of the history each time.
 */
export function useActiveServices(where: RegionParams) {
  return useQuery({
    queryKey: keys.activeServices(where),
    queryFn: () => services.active(where),
    refetchOnWindowFocus: false,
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
export function useCallOperation(where: RegionParams, service: string) {
  return useMutation({
    mutationFn: ({ operation, input }: { operation: string; input: unknown }) =>
      services.call(where, service, operation, input),
  })
}
