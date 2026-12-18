// API Gateway: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { ApiGatewayV2, Jsonified } from "../sdk"
import type { ApiDeployment, ApiGatewayApi, ApiIntegration, ApiRoute, ApiStage } from "./client"

/** The stage that serves the API's root: its invoke URL has no stage name in it. */
export const apiDefaultStage = "$default"

/** The route key that matches every request no other route matches. */
export const apiDefaultRouteKey = "$default"

/** A route's Target names its integration as integrations/<id>. */
export const apiIntegrationPrefix = "integrations/"

/**
 * An API, from GetApi, CreateApi or GetApis: an API from GetApi or CreateApi
 * has every member optional; one from GetApis fits the same type.
 */
export function toApi(a: Jsonified<ApiGatewayV2.GetApiResponse>): ApiGatewayApi {
  const cors = a.CorsConfiguration
  return {
    id: a.ApiId ?? "",
    name: a.Name ?? "",
    protocol: a.ProtocolType ?? "",
    endpoint: a.ApiEndpoint ?? "",
    description: a.Description ?? "",
    created: a.CreatedDate ?? "",
    cors: cors
      ? {
          allowOrigins: cors.AllowOrigins ?? [],
          allowMethods: cors.AllowMethods ?? [],
          allowHeaders: cors.AllowHeaders ?? [],
        }
      : undefined,
  }
}

/** A route, from GetRoutes; its integration's ID comes from its Target. */
export function toRoute(r: Jsonified<ApiGatewayV2.Route>): ApiRoute {
  const target = r.Target ?? ""
  const integrationId = target.startsWith(apiIntegrationPrefix)
    ? target.slice(apiIntegrationPrefix.length)
    : undefined
  return {
    id: r.RouteId ?? "",
    key: r.RouteKey ?? "",
    integrationId,
    authorization: r.AuthorizationType ?? "NONE",
  }
}

/** An integration, from GetIntegrations. */
export function toIntegration(i: Jsonified<ApiGatewayV2.Integration>): ApiIntegration {
  return {
    id: i.IntegrationId ?? "",
    type: i.IntegrationType ?? "",
    uri: i.IntegrationUri ?? "",
    method: i.IntegrationMethod ?? "",
    payloadFormat: i.PayloadFormatVersion ?? "",
  }
}

/** A stage, from GetStages. */
export function toStage(s: Jsonified<ApiGatewayV2.Stage>): ApiStage {
  return {
    name: s.StageName ?? "",
    autoDeploy: s.AutoDeploy ?? false,
    deploymentId: s.DeploymentId ?? undefined,
    lastUpdated: s.LastUpdatedDate ?? "",
    statusMessage: s.LastDeploymentStatusMessage ?? "",
  }
}

/** A deployment, from GetDeployments. */
export function toDeployment(d: Jsonified<ApiGatewayV2.Deployment>): ApiDeployment {
  return {
    id: d.DeploymentId ?? "",
    status: d.DeploymentStatus ?? "",
    autoDeployed: d.AutoDeployed ?? false,
    created: d.CreatedDate ?? "",
    description: d.Description ?? "",
  }
}

/** The URL a stage serves the API at: the endpoint, plus the stage's name unless it is $default. */
export function apiInvokeUrl(endpoint: string, stage: string): string {
  if (stage === apiDefaultStage) {
    return endpoint
  }
  return `${endpoint}/${stage}`
}

/**
 * A curl command that sends a request a route matches, at a stage's invoke URL.
 * -k skips the certificate check: the instance's certificate isn't one curl trusts.
 */
export function apiCurlExample(invokeUrl: string, routeKey: string): string {
  if (routeKey === apiDefaultRouteKey) {
    return `curl -k ${invokeUrl}/`
  }
  const [method, path = "/"] = routeKey.split(" ")
  const url = `${invokeUrl}${path}`
  if (method === "GET" || method === "ANY") {
    return `curl -k ${url}`
  }
  return `curl -k -X ${method} ${url}`
}
