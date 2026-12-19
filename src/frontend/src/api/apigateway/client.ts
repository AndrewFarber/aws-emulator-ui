// API Gateway: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { allowsApi } from "@/features/apigateway/invoke-permission"
import { EngineError, sdkCall } from "../client"
import type { ApiGatewayV2, Lambda } from "../sdk"
import {
  apiDefaultStage,
  apiIntegrationPrefix,
  toApi,
  toDeployment,
  toIntegration,
  toRoute,
  toStage,
} from "./map"

export { apiCurlExample, apiDefaultRouteKey, apiDefaultStage, apiInvokeUrl } from "./map"

/** An API as the list and its page show it. */
export type ApiGatewayApi = {
  id: string
  name: string
  /** HTTP or WEBSOCKET. */
  protocol: string
  /** The address API Gateway serves the API at; a stage's invoke URL starts with it. */
  endpoint: string
  description: string
  created: string
  /** The API's CORS settings; undefined while CORS is off. */
  cors?: ApiCors
}

/** An API's CORS settings: what browsers on other origins may send. */
export type ApiCors = {
  allowOrigins: string[]
  allowMethods: string[]
  allowHeaders: string[]
}

/** What the create form sends: CORS is on when allowOrigins holds an origin. */
export type NewApiGatewayApi = {
  name: string
  description?: string
  allowOrigins: string[]
  /** Also create the $default stage, deploying each change on its own. */
  defaultStage: boolean
}

/** A route: which requests it matches (its route key) and the integration that answers them. */
export type ApiRoute = {
  id: string
  /** "GET /hello", "ANY /items/{id}", or "$default" for every request no other route matches. */
  key: string
  /** The ID of the integration the route sends requests to; undefined when it has none. */
  integrationId?: string
  /** NONE, JWT, AWS_IAM or CUSTOM. */
  authorization: string
}

/** What the route form sends. */
export type ApiRouteInput = { key: string; integrationId?: string }

/** An integration: what answers a route's requests. */
export type ApiIntegration = {
  id: string
  /** AWS_PROXY (a Lambda function), HTTP_PROXY (a URL), and so on. */
  type: string
  /** The function's ARN, or the URL. */
  uri: string
  method: string
  payloadFormat: string
}

/** What the integration form sends: a Lambda function, or a URL. */
export type NewApiIntegration =
  | { type: "lambda"; functionArn: string; allowInvoke: boolean }
  | { type: "http"; url: string }

/** A stage: a named snapshot of the API that serves requests. */
export type ApiStage = {
  name: string
  autoDeploy: boolean
  /** The deployment the stage serves; undefined until it has one. */
  deploymentId?: string
  lastUpdated: string
  statusMessage: string
}

/** A deployment: one snapshot of the API's routes and integrations. */
export type ApiDeployment = {
  id: string
  status: string
  autoDeployed: boolean
  created: string
  description: string
}

/** The HTTP methods a route key can start with; ANY matches all of them. */
export const apiRouteMethods = [
  "ANY",
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const

/** One page of an API Gateway list operation, as it crosses in a call. */
type ApiPageJson<Item> = { Items?: Item[]; NextToken?: string }

/** The Lambda permission API Gateway needs to invoke a function. */
const apiInvokeAction = "lambda:InvokeFunction"

/** Who invokes the function: API Gateway. */
const apiGatewayPrincipal = "apigateway.amazonaws.com"

/** Every item of one API Gateway list operation: fetchPage gets the page after a token. */
async function listApiGatewayPages<Item>(
  fetchPage: (token: string | undefined) => Promise<ApiPageJson<Item>>,
): Promise<Item[]> {
  const items: Item[] = []
  let token: string | undefined
  do {
    const output = await fetchPage(token)
    items.push(...(output.Items ?? []))
    token = output.NextToken ?? undefined
  } while (token)
  return items
}

/** The NextToken member for a page after the first. */
function apiNextToken(token: string | undefined) {
  return token ? { NextToken: token } : {}
}

/** The route's Target member for an integration, or undefined when there is none. */
function routeTarget(integrationId: string | undefined): string | undefined {
  return integrationId ? `${apiIntegrationPrefix}${integrationId}` : undefined
}

/**
 * The execute-api ARN that covers every route of an API, for a Lambda
 * permission's SourceArn. Region and account come from the function's ARN
 * (arn:aws:lambda:<region>:<account>:function:<name>), which the API shares.
 */
function apiSourceArn(functionArn: string, apiId: string): string {
  const parts = functionArn.split(":")
  const region = parts[3]
  const account = parts[4]
  return `arn:aws:execute-api:${region}:${account}:${apiId}/*`
}

/** Whether an error is the instance answering with this error code. */
function isApiGatewayError(err: unknown, code: string): boolean {
  return err instanceof EngineError && err.code === code
}

/**
 * Lets API Gateway invoke a function for one API, with a statement in the
 * function's resource policy. A statement already there for this API is kept.
 */
async function allowApiToInvoke(instance: string, functionArn: string, apiId: string) {
  try {
    await sdkCall<Lambda.AddPermissionRequest, Lambda.AddPermissionResponse>(
      instance,
      "lambda",
      "AddPermission",
      {
        FunctionName: functionArn,
        StatementId: `apigateway-${apiId}`,
        Action: apiInvokeAction,
        Principal: apiGatewayPrincipal,
        SourceArn: apiSourceArn(functionArn, apiId),
      },
    )
  } catch (err) {
    // An earlier integration of this API already added the statement.
    if (!isApiGatewayError(err, "ResourceConflictException")) {
      throw err
    }
  }
}

export const apiGateway = {
  /**
   * Whether a function's resource policy lets this API invoke it (Lambda's
   * GetPolicy); a function with no policy at all doesn't.
   */
  invokeAllowed: async (instance: string, functionArn: string, apiId: string): Promise<boolean> => {
    try {
      const output = await sdkCall<Lambda.GetPolicyRequest, Lambda.GetPolicyResponse>(
        instance,
        "lambda",
        "GetPolicy",
        { FunctionName: functionArn },
      )
      return allowsApi(output.Policy ?? "", functionArn, apiId)
    } catch (err) {
      if (isApiGatewayError(err, "ResourceNotFoundException")) return false
      throw err
    }
  },

  /** Adds the statement that lets this API invoke the function. */
  allowInvoke: (instance: string, functionArn: string, apiId: string) =>
    allowApiToInvoke(instance, functionArn, apiId),

  /** Every API, sorted by name. */
  listApis: async (instance: string): Promise<ApiGatewayApi[]> => {
    const items = await listApiGatewayPages((token) =>
      sdkCall<ApiGatewayV2.GetApisRequest, ApiGatewayV2.GetApisResponse>(
        instance,
        "apigatewayv2",
        "GetApis",
        apiNextToken(token),
      ),
    )
    return items.map(toApi).sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One API, by its ID. */
  getApi: async (instance: string, apiId: string): Promise<ApiGatewayApi> => {
    const output = await sdkCall<ApiGatewayV2.GetApiRequest, ApiGatewayV2.GetApiResponse>(
      instance,
      "apigatewayv2",
      "GetApi",
      { ApiId: apiId },
    )
    return toApi(output)
  },

  /**
   * Creates an HTTP API and returns its ID. With origins, CORS is on for them,
   * with every method and header allowed. With defaultStage, it also gets the
   * $default stage, which deploys each change on its own.
   */
  createApi: async (instance: string, api: NewApiGatewayApi): Promise<string> => {
    const cors =
      api.allowOrigins.length > 0
        ? { AllowOrigins: api.allowOrigins, AllowMethods: ["*"], AllowHeaders: ["*"] }
        : undefined
    const output = await sdkCall<ApiGatewayV2.CreateApiRequest, ApiGatewayV2.CreateApiResponse>(
      instance,
      "apigatewayv2",
      "CreateApi",
      {
        Name: api.name,
        ProtocolType: "HTTP",
        ...(api.description ? { Description: api.description } : {}),
        ...(cors ? { CorsConfiguration: cors } : {}),
      },
    )
    const apiId = output.ApiId
    if (!apiId) {
      throw new Error(`API Gateway returned no ID for the new API ${api.name}`)
    }
    if (api.defaultStage) {
      await apiGateway.createStage(instance, apiId, {
        name: apiDefaultStage,
        autoDeploy: true,
      })
    }
    return apiId
  },

  /** Deletes an API with its routes, integrations, stages and deployments. */
  deleteApi: (instance: string, apiId: string) =>
    sdkCall<ApiGatewayV2.DeleteApiRequest, object>(instance, "apigatewayv2", "DeleteApi", {
      ApiId: apiId,
    }),

  /** Every route of an API, sorted by route key. */
  listRoutes: async (instance: string, apiId: string): Promise<ApiRoute[]> => {
    const items = await listApiGatewayPages((token) =>
      sdkCall<ApiGatewayV2.GetRoutesRequest, ApiGatewayV2.GetRoutesResponse>(
        instance,
        "apigatewayv2",
        "GetRoutes",
        { ApiId: apiId, ...apiNextToken(token) },
      ),
    )
    return items.map(toRoute).sort((a, b) => a.key.localeCompare(b.key))
  },

  /** Creates a route, sending its requests to an integration when one is given. */
  createRoute: (instance: string, apiId: string, route: ApiRouteInput) =>
    sdkCall<ApiGatewayV2.CreateRouteRequest, ApiGatewayV2.CreateRouteResult>(
      instance,
      "apigatewayv2",
      "CreateRoute",
      {
        ApiId: apiId,
        RouteKey: route.key,
        ...(route.integrationId ? { Target: routeTarget(route.integrationId) } : {}),
      },
    ),

  /** Changes a route's key and integration. */
  updateRoute: (instance: string, apiId: string, routeId: string, route: ApiRouteInput) =>
    sdkCall<ApiGatewayV2.UpdateRouteRequest, ApiGatewayV2.UpdateRouteResult>(
      instance,
      "apigatewayv2",
      "UpdateRoute",
      {
        ApiId: apiId,
        RouteId: routeId,
        RouteKey: route.key,
        // An empty Target takes the route's integration away.
        Target: routeTarget(route.integrationId) ?? "",
      },
    ),

  /** Deletes a route. */
  deleteRoute: (instance: string, apiId: string, routeId: string) =>
    sdkCall<ApiGatewayV2.DeleteRouteRequest, object>(instance, "apigatewayv2", "DeleteRoute", {
      ApiId: apiId,
      RouteId: routeId,
    }),

  /** Every integration of an API. */
  listIntegrations: async (instance: string, apiId: string): Promise<ApiIntegration[]> => {
    const items = await listApiGatewayPages((token) =>
      sdkCall<ApiGatewayV2.GetIntegrationsRequest, ApiGatewayV2.GetIntegrationsResponse>(
        instance,
        "apigatewayv2",
        "GetIntegrations",
        { ApiId: apiId, ...apiNextToken(token) },
      ),
    )
    return items.map(toIntegration)
  },

  /**
   * Creates an integration. A Lambda one is a proxy (payload format 2.0); with
   * allowInvoke, the function's policy first lets API Gateway invoke it for
   * this API. An HTTP one forwards every method to the URL (format 1.0).
   */
  createIntegration: async (instance: string, apiId: string, integration: NewApiIntegration) => {
    if (integration.type === "lambda") {
      if (integration.allowInvoke) {
        await allowApiToInvoke(instance, integration.functionArn, apiId)
      }
      return sdkCall<ApiGatewayV2.CreateIntegrationRequest, ApiGatewayV2.CreateIntegrationResult>(
        instance,
        "apigatewayv2",
        "CreateIntegration",
        {
          ApiId: apiId,
          IntegrationType: "AWS_PROXY",
          IntegrationUri: integration.functionArn,
          PayloadFormatVersion: "2.0",
        },
      )
    }
    return sdkCall<ApiGatewayV2.CreateIntegrationRequest, ApiGatewayV2.CreateIntegrationResult>(
      instance,
      "apigatewayv2",
      "CreateIntegration",
      {
        ApiId: apiId,
        IntegrationType: "HTTP_PROXY",
        IntegrationUri: integration.url,
        IntegrationMethod: "ANY",
        PayloadFormatVersion: "1.0",
      },
    )
  },

  /** Deletes an integration; API Gateway refuses while a route uses it. */
  deleteIntegration: (instance: string, apiId: string, integrationId: string) =>
    sdkCall<ApiGatewayV2.DeleteIntegrationRequest, object>(
      instance,
      "apigatewayv2",
      "DeleteIntegration",
      { ApiId: apiId, IntegrationId: integrationId },
    ),

  /** Every stage of an API, sorted by name. */
  listStages: async (instance: string, apiId: string): Promise<ApiStage[]> => {
    const items = await listApiGatewayPages((token) =>
      sdkCall<ApiGatewayV2.GetStagesRequest, ApiGatewayV2.GetStagesResponse>(
        instance,
        "apigatewayv2",
        "GetStages",
        { ApiId: apiId, ...apiNextToken(token) },
      ),
    )
    return items.map(toStage).sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates a stage; with autoDeploy, each change to the API is deployed to it on its own. */
  createStage: (instance: string, apiId: string, stage: { name: string; autoDeploy: boolean }) =>
    sdkCall<ApiGatewayV2.CreateStageRequest, ApiGatewayV2.CreateStageResponse>(
      instance,
      "apigatewayv2",
      "CreateStage",
      { ApiId: apiId, StageName: stage.name, AutoDeploy: stage.autoDeploy },
    ),

  /** Deletes a stage; its invoke URL stops answering. */
  deleteStage: (instance: string, apiId: string, stage: string) =>
    sdkCall<ApiGatewayV2.DeleteStageRequest, object>(instance, "apigatewayv2", "DeleteStage", {
      ApiId: apiId,
      StageName: stage,
    }),

  /** Every deployment of an API, newest first. */
  listDeployments: async (instance: string, apiId: string): Promise<ApiDeployment[]> => {
    const items = await listApiGatewayPages((token) =>
      sdkCall<ApiGatewayV2.GetDeploymentsRequest, ApiGatewayV2.GetDeploymentsResponse>(
        instance,
        "apigatewayv2",
        "GetDeployments",
        { ApiId: apiId, ...apiNextToken(token) },
      ),
    )
    return items.map(toDeployment).sort((a, b) => b.created.localeCompare(a.created))
  },

  /** Deploys the API's routes and integrations as they are now to a stage. */
  deployStage: (instance: string, apiId: string, stage: string, description?: string) =>
    sdkCall<ApiGatewayV2.CreateDeploymentRequest, ApiGatewayV2.CreateDeploymentResponse>(
      instance,
      "apigatewayv2",
      "CreateDeployment",
      {
        ApiId: apiId,
        StageName: stage,
        ...(description ? { Description: description } : {}),
      },
    ),
}
