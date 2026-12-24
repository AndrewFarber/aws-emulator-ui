// API Gateway's REST APIs: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { lambda } from "../lambda/client"
import { useChange } from "../queries"
import { type MethodCall, restApis } from "./client"

const restKeys = {
  all: (where: RegionParams) => ["apigateway-rest", where] as const,
  apis: (where: RegionParams) => ["apigateway-rest", where, "apis"] as const,
  api: (where: RegionParams, id: string) => ["apigateway-rest", where, "api", id] as const,
  keys: (where: RegionParams) => ["apigateway-rest", where, "keys"] as const,
  plans: (where: RegionParams) => ["apigateway-rest", where, "plans"] as const,
}

export function useRestApis(where: RegionParams) {
  return useQuery({ queryKey: restKeys.apis(where), queryFn: () => restApis.list(where) })
}

export function useRestApi(where: RegionParams, id: string) {
  return useQuery({
    queryKey: [...restKeys.api(where, id), "summary"] as const,
    queryFn: () => restApis.get(where, id),
  })
}

export function useResources(where: RegionParams, id: string) {
  return useQuery({
    queryKey: [...restKeys.api(where, id), "resources"] as const,
    queryFn: () => restApis.resources(where, id),
  })
}

export function useStages(where: RegionParams, id: string) {
  return useQuery({
    queryKey: [...restKeys.api(where, id), "stages"] as const,
    queryFn: () => restApis.stages(where, id),
  })
}

export function useDeployments(where: RegionParams, id: string) {
  return useQuery({
    queryKey: [...restKeys.api(where, id), "deployments"] as const,
    queryFn: () => restApis.deployments(where, id),
  })
}

/** Calls one method through TestInvokeMethod: a real call, so not a query that refetches. */
export function useTestMethod(where: RegionParams, id: string) {
  return useMutation({ mutationFn: (call: MethodCall) => restApis.test(where, id, call) })
}

/** Whether a function's resource policy lets this API invoke it, as the HTTP API console checks. */
export function useInvokeAllowed(where: RegionParams, id: string, functionArn: string | undefined) {
  return useQuery({
    queryKey: [...restKeys.api(where, id), "invoke-allowed", functionArn] as const,
    queryFn: () => lambda.apiInvokeAllowed(where, functionArn ?? "", id),
    enabled: functionArn !== undefined,
  })
}

export function useAllowInvoke(where: RegionParams, id: string) {
  return useChange(
    (functionArn: string) => lambda.allowApiInvoke(where, functionArn, id),
    restKeys.api(where, id),
  )
}

export function useDeploy(where: RegionParams, id: string) {
  return useChange(
    ({ stage, description }: { stage: string; description: string }) =>
      restApis.deploy(where, id, stage, description),
    restKeys.api(where, id),
  )
}

export function useExport(where: RegionParams, id: string, stage: string | undefined) {
  return useQuery({
    queryKey: [...restKeys.api(where, id), "export", stage] as const,
    queryFn: () => restApis.export(where, id, stage ?? ""),
    enabled: stage !== undefined,
  })
}

export function useDeleteRestApi(where: RegionParams) {
  return useChange((id: string) => restApis.delete(where, id), restKeys.apis(where))
}

export function useImportRestApi(where: RegionParams) {
  return useChange((document: string) => restApis.import(where, document), restKeys.apis(where))
}

export function useApiKeys(where: RegionParams) {
  return useQuery({ queryKey: restKeys.keys(where), queryFn: () => restApis.apiKeys(where) })
}

/** Every usage plan with the IDs of its keys. */
export function useUsagePlans(where: RegionParams) {
  return useQuery({
    queryKey: restKeys.plans(where),
    queryFn: async () => {
      const plans = await restApis.usagePlans(where)
      return Promise.all(
        plans.map(async (plan) => ({
          ...plan,
          keyIds: await restApis.planKeys(where, plan.id),
        })),
      )
    },
  })
}

/** Creates an API key, and adds it to a usage plan when one is given. */
export function useCreateApiKey(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ name, planId }: { name: string; planId?: string }) => {
      const keyId = await restApis.createApiKey(where, name)
      if (planId) await restApis.addKeyToPlan(where, planId, keyId)
      return keyId
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: restKeys.keys(where) }),
        qc.invalidateQueries({ queryKey: restKeys.plans(where) }),
      ]),
  })
}

export function useDeleteApiKey(where: RegionParams) {
  return useChange((id: string) => restApis.deleteApiKey(where, id), restKeys.all(where))
}
