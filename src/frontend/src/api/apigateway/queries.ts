// API Gateway: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  type ApiRouteInput,
  apiGateway,
  type NewApiGatewayApi,
  type NewApiIntegration,
} from "./client"

const apiGatewayKeys = {
  apis: (instance: string) => ["apigateway", instance, "apis"] as const,
  api: (instance: string, apiId: string) => ["apigateway", instance, "api", apiId] as const,
  routes: (instance: string, apiId: string) =>
    ["apigateway", instance, "api", apiId, "routes"] as const,
  integrations: (instance: string, apiId: string) =>
    ["apigateway", instance, "api", apiId, "integrations"] as const,
  stages: (instance: string, apiId: string) =>
    ["apigateway", instance, "api", apiId, "stages"] as const,
  deployments: (instance: string, apiId: string) =>
    ["apigateway", instance, "api", apiId, "deployments"] as const,
}

/** Every API on an instance. */
export function useApiGatewayApis(instance: string) {
  return useQuery({
    queryKey: apiGatewayKeys.apis(instance),
    queryFn: () => apiGateway.listApis(instance),
  })
}

/** One API, by its ID. */
export function useApiGatewayApi(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.api(instance, apiId),
    queryFn: () => apiGateway.getApi(instance, apiId),
  })
}

/** Creates an HTTP API, and with defaultStage its $default stage; resolves to its ID. */
export function useCreateApiGatewayApi(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (api: NewApiGatewayApi) => apiGateway.createApi(instance, api),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.apis(instance) }),
  })
}

/** Deletes an API. Only the list is refetched: the deleted API's own queries would only fail. */
export function useDeleteApiGatewayApi(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (apiId: string) => apiGateway.deleteApi(instance, apiId),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.apis(instance) }),
  })
}

/** Every route of an API. */
export function useApiRoutes(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.routes(instance, apiId),
    queryFn: () => apiGateway.listRoutes(instance, apiId),
  })
}

/**
 * Creates a route. A stage that deploys on its own gets a new deployment, so
 * all of the API refetches.
 */
export function useCreateApiRoute(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (route: ApiRouteInput) => apiGateway.createRoute(instance, apiId, route),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Changes a route's key and integration; all of the API refetches. */
export function useUpdateApiRoute(instance: string, apiId: string, routeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (route: ApiRouteInput) => apiGateway.updateRoute(instance, apiId, routeId, route),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Deletes a route; all of the API refetches. */
export function useDeleteApiRoute(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (routeId: string) => apiGateway.deleteRoute(instance, apiId, routeId),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Every integration of an API. */
export function useApiIntegrations(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.integrations(instance, apiId),
    queryFn: () => apiGateway.listIntegrations(instance, apiId),
  })
}

/** Creates an integration, and for a function maybe its permission; all of the API refetches. */
export function useCreateApiIntegration(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (integration: NewApiIntegration) =>
      apiGateway.createIntegration(instance, apiId, integration),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Deletes an integration no route uses; all of the API refetches. */
export function useDeleteApiIntegration(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (integrationId: string) =>
      apiGateway.deleteIntegration(instance, apiId, integrationId),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Whether the function lets the API invoke it. */
export function useInvokeAllowed(instance: string, apiId: string, functionArn: string) {
  return useQuery({
    queryKey: [...apiGatewayKeys.api(instance, apiId), "invoke-allowed", functionArn],
    queryFn: () => apiGateway.invokeAllowed(instance, functionArn, apiId),
  })
}

/** Lets the API invoke the function; all of the API refetches. */
export function useAllowInvoke(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (functionArn: string) => apiGateway.allowInvoke(instance, functionArn, apiId),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Every stage of an API. */
export function useApiStages(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.stages(instance, apiId),
    queryFn: () => apiGateway.listStages(instance, apiId),
  })
}

/** Creates a stage; one that deploys on its own gets a deployment, so all of the API refetches. */
export function useCreateApiStage(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (stage: { name: string; autoDeploy: boolean }) =>
      apiGateway.createStage(instance, apiId, stage),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Deletes a stage; all of the API refetches. */
export function useDeleteApiStage(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (stage: string) => apiGateway.deleteStage(instance, apiId, stage),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Every deployment of an API. */
export function useApiDeployments(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.deployments(instance, apiId),
    queryFn: () => apiGateway.listDeployments(instance, apiId),
  })
}

/** Deploys the API as it is now to a stage; all of the API refetches. */
export function useDeployApiStage(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ stage, description }: { stage: string; description?: string }) =>
      apiGateway.deployStage(instance, apiId, stage, description),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}
