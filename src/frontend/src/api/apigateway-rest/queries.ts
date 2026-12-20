// API Gateway's REST APIs: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { apiGateway } from "../apigateway/client"
import { type MethodCall, restApis } from "./client"

const restKeys = {
  all: (instance: string) => ["apigateway-rest", instance] as const,
  apis: (instance: string) => ["apigateway-rest", instance, "apis"] as const,
  api: (instance: string, id: string) => ["apigateway-rest", instance, "api", id] as const,
  keys: (instance: string) => ["apigateway-rest", instance, "keys"] as const,
  plans: (instance: string) => ["apigateway-rest", instance, "plans"] as const,
}

export function useRestApis(instance: string) {
  return useQuery({ queryKey: restKeys.apis(instance), queryFn: () => restApis.list(instance) })
}

export function useRestApi(instance: string, id: string) {
  return useQuery({
    queryKey: [...restKeys.api(instance, id), "summary"] as const,
    queryFn: () => restApis.get(instance, id),
  })
}

export function useResources(instance: string, id: string) {
  return useQuery({
    queryKey: [...restKeys.api(instance, id), "resources"] as const,
    queryFn: () => restApis.resources(instance, id),
  })
}

export function useStages(instance: string, id: string) {
  return useQuery({
    queryKey: [...restKeys.api(instance, id), "stages"] as const,
    queryFn: () => restApis.stages(instance, id),
  })
}

export function useDeployments(instance: string, id: string) {
  return useQuery({
    queryKey: [...restKeys.api(instance, id), "deployments"] as const,
    queryFn: () => restApis.deployments(instance, id),
  })
}

/** Calls one method through TestInvokeMethod: a real call, so not a query that refetches. */
export function useTestMethod(instance: string, id: string) {
  return useMutation({ mutationFn: (call: MethodCall) => restApis.test(instance, id, call) })
}

/** Whether a function's resource policy lets this API invoke it, as the HTTP API console checks. */
export function useInvokeAllowed(instance: string, id: string, functionArn: string | undefined) {
  return useQuery({
    queryKey: [...restKeys.api(instance, id), "invoke-allowed", functionArn] as const,
    queryFn: () => apiGateway.invokeAllowed(instance, functionArn ?? "", id),
    enabled: functionArn !== undefined,
  })
}

export function useAllowInvoke(instance: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (functionArn: string) => apiGateway.allowInvoke(instance, functionArn, id),
    onSettled: () => qc.invalidateQueries({ queryKey: restKeys.api(instance, id) }),
  })
}

export function useDeploy(instance: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ stage, description }: { stage: string; description: string }) =>
      restApis.deploy(instance, id, stage, description),
    onSettled: () => qc.invalidateQueries({ queryKey: restKeys.api(instance, id) }),
  })
}

export function useExport(instance: string, id: string, stage: string | undefined) {
  return useQuery({
    queryKey: [...restKeys.api(instance, id), "export", stage] as const,
    queryFn: () => restApis.export(instance, id, stage ?? ""),
    enabled: stage !== undefined,
  })
}

export function useDeleteRestApi(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => restApis.delete(instance, id),
    onSettled: () => qc.invalidateQueries({ queryKey: restKeys.apis(instance) }),
  })
}

export function useImportRestApi(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (document: string) => restApis.import(instance, document),
    onSettled: () => qc.invalidateQueries({ queryKey: restKeys.apis(instance) }),
  })
}

export function useApiKeys(instance: string) {
  return useQuery({ queryKey: restKeys.keys(instance), queryFn: () => restApis.apiKeys(instance) })
}

/** Every usage plan with the IDs of its keys. */
export function useUsagePlans(instance: string) {
  return useQuery({
    queryKey: restKeys.plans(instance),
    queryFn: async () => {
      const plans = await restApis.usagePlans(instance)
      return Promise.all(
        plans.map(async (plan) => ({
          ...plan,
          keyIds: await restApis.planKeys(instance, plan.id),
        })),
      )
    },
  })
}

/** Creates an API key, and adds it to a usage plan when one is given. */
export function useCreateApiKey(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ name, planId }: { name: string; planId?: string }) => {
      const keyId = await restApis.createApiKey(instance, name)
      if (planId) await restApis.addKeyToPlan(instance, planId, keyId)
      return keyId
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: restKeys.keys(instance) }),
        qc.invalidateQueries({ queryKey: restKeys.plans(instance) }),
      ]),
  })
}

export function useDeleteApiKey(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => restApis.deleteApiKey(instance, id),
    onSettled: () => qc.invalidateQueries({ queryKey: restKeys.all(instance) }),
  })
}
