// API Gateway: TanStack Query hooks for its console, and their query keys.

import { useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { lambda } from "../lambda/client"
import { useChange } from "../queries"
import {
  type ApiRouteInput,
  apiGateway,
  type NewApiGatewayApi,
  type NewApiIntegration,
} from "./client"

const apiGatewayKeys = {
  apis: (where: RegionParams) => ["apigateway", where, "apis"] as const,
  api: (where: RegionParams, apiId: string) => ["apigateway", where, "api", apiId] as const,
  routes: (where: RegionParams, apiId: string) =>
    ["apigateway", where, "api", apiId, "routes"] as const,
  integrations: (where: RegionParams, apiId: string) =>
    ["apigateway", where, "api", apiId, "integrations"] as const,
  stages: (where: RegionParams, apiId: string) =>
    ["apigateway", where, "api", apiId, "stages"] as const,
  deployments: (where: RegionParams, apiId: string) =>
    ["apigateway", where, "api", apiId, "deployments"] as const,
}

/** Every API on an instance. */
export function useApiGatewayApis(where: RegionParams) {
  return useQuery({
    queryKey: apiGatewayKeys.apis(where),
    queryFn: () => apiGateway.listApis(where),
  })
}

/** One API, by its ID. */
export function useApiGatewayApi(where: RegionParams, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.api(where, apiId),
    queryFn: () => apiGateway.getApi(where, apiId),
  })
}

/** Creates an HTTP API, and with defaultStage its $default stage; resolves to its ID. */
export function useCreateApiGatewayApi(where: RegionParams) {
  return useChange(
    (api: NewApiGatewayApi) => apiGateway.createApi(where, api),
    apiGatewayKeys.apis(where),
  )
}

/** Deletes an API. Only the list is refetched: the deleted API's own queries would only fail. */
export function useDeleteApiGatewayApi(where: RegionParams) {
  return useChange(
    (apiId: string) => apiGateway.deleteApi(where, apiId),
    apiGatewayKeys.apis(where),
  )
}

/** Every route of an API. */
export function useApiRoutes(where: RegionParams, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.routes(where, apiId),
    queryFn: () => apiGateway.listRoutes(where, apiId),
  })
}

/**
 * Creates a route. A stage that deploys on its own gets a new deployment, so
 * all of the API refetches.
 */
export function useCreateApiRoute(where: RegionParams, apiId: string) {
  return useChange(
    (route: ApiRouteInput) => apiGateway.createRoute(where, apiId, route),
    apiGatewayKeys.api(where, apiId),
  )
}

/** Changes a route's key and integration; all of the API refetches. */
export function useUpdateApiRoute(where: RegionParams, apiId: string, routeId: string) {
  return useChange(
    (route: ApiRouteInput) => apiGateway.updateRoute(where, apiId, routeId, route),
    apiGatewayKeys.api(where, apiId),
  )
}

/** Deletes a route; all of the API refetches. */
export function useDeleteApiRoute(where: RegionParams, apiId: string) {
  return useChange(
    (routeId: string) => apiGateway.deleteRoute(where, apiId, routeId),
    apiGatewayKeys.api(where, apiId),
  )
}

/** Every integration of an API. */
export function useApiIntegrations(where: RegionParams, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.integrations(where, apiId),
    queryFn: () => apiGateway.listIntegrations(where, apiId),
  })
}

/** Creates an integration, and for a function maybe its permission; all of the API refetches. */
export function useCreateApiIntegration(where: RegionParams, apiId: string) {
  return useChange(
    (integration: NewApiIntegration) => apiGateway.createIntegration(where, apiId, integration),
    apiGatewayKeys.api(where, apiId),
  )
}

/** Deletes an integration no route uses; all of the API refetches. */
export function useDeleteApiIntegration(where: RegionParams, apiId: string) {
  return useChange(
    (integrationId: string) => apiGateway.deleteIntegration(where, apiId, integrationId),
    apiGatewayKeys.api(where, apiId),
  )
}

/** Whether the function lets the API invoke it. */
export function useInvokeAllowed(where: RegionParams, apiId: string, functionArn: string) {
  return useQuery({
    queryKey: [...apiGatewayKeys.api(where, apiId), "invoke-allowed", functionArn],
    queryFn: () => lambda.apiInvokeAllowed(where, functionArn, apiId),
  })
}

/** Lets the API invoke the function; all of the API refetches. */
export function useAllowInvoke(where: RegionParams, apiId: string) {
  return useChange(
    (functionArn: string) => lambda.allowApiInvoke(where, functionArn, apiId),
    apiGatewayKeys.api(where, apiId),
  )
}

/** Every stage of an API. */
export function useApiStages(where: RegionParams, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.stages(where, apiId),
    queryFn: () => apiGateway.listStages(where, apiId),
  })
}

/** Creates a stage; one that deploys on its own gets a deployment, so all of the API refetches. */
export function useCreateApiStage(where: RegionParams, apiId: string) {
  return useChange(
    (stage: { name: string; autoDeploy: boolean }) => apiGateway.createStage(where, apiId, stage),
    apiGatewayKeys.api(where, apiId),
  )
}

/** Deletes a stage; all of the API refetches. */
export function useDeleteApiStage(where: RegionParams, apiId: string) {
  return useChange(
    (stage: string) => apiGateway.deleteStage(where, apiId, stage),
    apiGatewayKeys.api(where, apiId),
  )
}

/** Every deployment of an API. */
export function useApiDeployments(where: RegionParams, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.deployments(where, apiId),
    queryFn: () => apiGateway.listDeployments(where, apiId),
  })
}

/** Deploys the API as it is now to a stage; all of the API refetches. */
export function useDeployApiStage(where: RegionParams, apiId: string) {
  return useChange(
    ({ stage, description }: { stage: string; description?: string }) =>
      apiGateway.deployStage(where, apiId, stage, description),
    apiGatewayKeys.api(where, apiId),
  )
}
