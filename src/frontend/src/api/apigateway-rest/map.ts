// API Gateway's REST APIs: outputs, as they cross in a call, in the shapes
// the console works with. Plain functions, no React, so `just test-web` tests
// them under plain Node.

import type { APIGateway, Jsonified } from "../sdk"

export type RestApi = {
  id: string
  name: string
  description?: string
  created?: string
  /** EDGE, REGIONAL or PRIVATE. */
  endpointTypes: string[]
  /** HEADER (x-api-key) or AUTHORIZER. */
  apiKeySource?: string
}

export function restApi(a: Jsonified<APIGateway.RestApi>): RestApi {
  return {
    id: a.id ?? "",
    name: a.name ?? "",
    ...(a.description && { description: a.description }),
    ...(a.createdDate !== undefined && { created: a.createdDate }),
    endpointTypes: a.endpointConfiguration?.types ?? [],
    ...(a.apiKeySource && { apiKeySource: a.apiKeySource }),
  }
}

/** A method's integration: where a request goes. */
export type Integration = {
  /** AWS_PROXY, AWS, HTTP, HTTP_PROXY or MOCK. */
  type: string
  uri?: string
  /** The method the integration calls with (POST for Lambda). */
  httpMethod?: string
}

export type Method = {
  httpMethod: string
  /** NONE, AWS_IAM, CUSTOM or COGNITO_USER_POOLS. */
  authorization: string
  apiKeyRequired: boolean
  integration?: Integration
}

export type Resource = {
  id: string
  path: string
  /** How deep it is: / is 0, /items 1, /items/{id} 2. */
  depth: number
  methods: Method[]
}

/** The order methods show in: the usual verbs first, ANY last. */
const methodOrder = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "ANY"]

function byMethod(a: Method, b: Method): number {
  const rank = (m: string) =>
    methodOrder.includes(m) ? methodOrder.indexOf(m) : methodOrder.length
  return rank(a.httpMethod) - rank(b.httpMethod)
}

/** An API's resources as a tree in path order, each with its methods. */
export function resources(items: Jsonified<APIGateway.Resource>[]): Resource[] {
  return items
    .map((r) => {
      const path = r.path ?? "/"
      return {
        id: r.id ?? "",
        path,
        depth: path === "/" ? 0 : path.split("/").length - 1,
        methods: Object.entries(r.resourceMethods ?? {})
          .map(([httpMethod, m]) => ({
            httpMethod,
            authorization: m.authorizationType ?? "NONE",
            apiKeyRequired: m.apiKeyRequired ?? false,
            ...(m.methodIntegration && {
              integration: {
                type: m.methodIntegration.type ?? "",
                ...(m.methodIntegration.uri && { uri: m.methodIntegration.uri }),
                ...(m.methodIntegration.httpMethod && {
                  httpMethod: m.methodIntegration.httpMethod,
                }),
              },
            }),
          }))
          .sort(byMethod),
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}

export type Stage = {
  name: string
  deploymentId: string
  description?: string
  created?: string
  updated?: string
  variables: Record<string, string>
  tracing: boolean
}

export function stage(s: Jsonified<APIGateway.Stage>): Stage {
  return {
    name: s.stageName ?? "",
    deploymentId: s.deploymentId ?? "",
    ...(s.description && { description: s.description }),
    ...(s.createdDate !== undefined && { created: s.createdDate }),
    ...(s.lastUpdatedDate !== undefined && { updated: s.lastUpdatedDate }),
    variables: s.variables ?? {},
    tracing: s.tracingEnabled ?? false,
  }
}

export type Deployment = { id: string; description?: string; created?: string }

export function deployment(d: Jsonified<APIGateway.Deployment>): Deployment {
  return {
    id: d.id ?? "",
    ...(d.description && { description: d.description }),
    ...(d.createdDate !== undefined && { created: d.createdDate }),
  }
}

export type ApiKey = {
  id: string
  name: string
  value?: string
  enabled: boolean
  created?: string
}

export function apiKey(k: Jsonified<APIGateway.ApiKey>): ApiKey {
  return {
    id: k.id ?? "",
    name: k.name ?? "",
    ...(k.value && { value: k.value }),
    enabled: k.enabled ?? false,
    ...(k.createdDate !== undefined && { created: k.createdDate }),
  }
}

export type UsagePlan = {
  id: string
  name: string
  /** Its API stages, as "apiId/stage". */
  stages: { apiId: string; stage: string }[]
  rateLimit?: number
  burstLimit?: number
  quota?: string
}

export function usagePlan(p: Jsonified<APIGateway.UsagePlan>): UsagePlan {
  return {
    id: p.id ?? "",
    name: p.name ?? "",
    stages: (p.apiStages ?? []).map((s) => ({ apiId: s.apiId ?? "", stage: s.stage ?? "" })),
    ...(p.throttle?.rateLimit !== undefined && { rateLimit: p.throttle.rateLimit }),
    ...(p.throttle?.burstLimit !== undefined && { burstLimit: p.throttle.burstLimit }),
    ...(p.quota?.limit !== undefined && {
      quota: `${p.quota.limit} a ${(p.quota.period ?? "DAY").toLowerCase()}`,
    }),
  }
}

/** What a test call answered: status, latency, headers, body, and API Gateway's log. */
export type TestResult = {
  status: number
  latencyMs: number
  headers: Record<string, string>
  body: string
  log: string
}

export function testResult(r: Jsonified<APIGateway.TestInvokeMethodResponse>): TestResult {
  return {
    status: r.status ?? 0,
    latencyMs: r.latency ?? 0,
    headers: r.headers ?? {},
    body: r.body ?? "",
    log: r.log ?? "",
  }
}
