// API Gateway's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  apiCurlExample,
  apiInvokeUrl,
  toApi,
  toDeployment,
  toIntegration,
  toRoute,
  toStage,
} from "../src/api/apigateway/map.ts"
import type { ApiGatewayV2, Jsonified } from "../src/api/sdk.ts"

const endpoint = "https://a1b2c3d4e5.execute-api.localhost:4566"

test("an API keeps its endpoint and CORS settings", () => {
  const api: Jsonified<ApiGatewayV2.Api> = {
    ApiId: "a1b2c3d4e5",
    Name: "orders",
    ProtocolType: "HTTP",
    RouteSelectionExpression: "$request.method $request.path",
    ApiEndpoint: endpoint,
    Description: "Orders API",
    CreatedDate: "2026-12-01T10:00:00.000Z",
    CorsConfiguration: { AllowOrigins: ["https://example.com"], AllowMethods: ["*"] },
  }
  assert.deepEqual(toApi(api), {
    id: "a1b2c3d4e5",
    name: "orders",
    protocol: "HTTP",
    endpoint,
    description: "Orders API",
    created: "2026-12-01T10:00:00.000Z",
    cors: { allowOrigins: ["https://example.com"], allowMethods: ["*"], allowHeaders: [] },
  })
})

test("an API without CORS or optional members", () => {
  assert.deepEqual(toApi({}), {
    id: "",
    name: "",
    protocol: "",
    endpoint: "",
    description: "",
    created: "",
    cors: undefined,
  })
})

test("a route's integration comes from its Target", () => {
  const route: Jsonified<ApiGatewayV2.Route> = {
    RouteId: "r1",
    RouteKey: "GET /hello",
    Target: "integrations/i1",
    AuthorizationType: "JWT",
  }
  assert.deepEqual(toRoute(route), {
    id: "r1",
    key: "GET /hello",
    integrationId: "i1",
    authorization: "JWT",
  })
})

test("a route with no integration, or a Target of another kind, has none", () => {
  assert.deepEqual(toRoute({ RouteKey: "$default" }), {
    id: "",
    key: "$default",
    integrationId: undefined,
    authorization: "NONE",
  })
  assert.equal(toRoute({ RouteKey: "ANY /", Target: "elsewhere/i1" }).integrationId, undefined)
})

test("an integration keeps its type, URI, method and payload format", () => {
  const integration: Jsonified<ApiGatewayV2.Integration> = {
    IntegrationId: "i1",
    IntegrationType: "AWS_PROXY",
    IntegrationUri: "arn:aws:lambda:us-east-1:000000000000:function:hello",
    IntegrationMethod: "POST",
    PayloadFormatVersion: "2.0",
  }
  assert.deepEqual(toIntegration(integration), {
    id: "i1",
    type: "AWS_PROXY",
    uri: "arn:aws:lambda:us-east-1:000000000000:function:hello",
    method: "POST",
    payloadFormat: "2.0",
  })
  assert.deepEqual(toIntegration({}), {
    id: "",
    type: "",
    uri: "",
    method: "",
    payloadFormat: "",
  })
})

test("a stage keeps its deployment and status", () => {
  const stage: Jsonified<ApiGatewayV2.Stage> = {
    StageName: "$default",
    AutoDeploy: true,
    DeploymentId: "d1",
    LastUpdatedDate: "2026-12-01T10:05:00.000Z",
    LastDeploymentStatusMessage: "Successfully deployed stage with deployment ID 'd1'",
  }
  assert.deepEqual(toStage(stage), {
    name: "$default",
    autoDeploy: true,
    deploymentId: "d1",
    lastUpdated: "2026-12-01T10:05:00.000Z",
    statusMessage: "Successfully deployed stage with deployment ID 'd1'",
  })
  assert.deepEqual(toStage({ StageName: "prod" }), {
    name: "prod",
    autoDeploy: false,
    deploymentId: undefined,
    lastUpdated: "",
    statusMessage: "",
  })
})

test("a deployment keeps its status and creation date", () => {
  const deployment: Jsonified<ApiGatewayV2.Deployment> = {
    DeploymentId: "d1",
    DeploymentStatus: "DEPLOYED",
    AutoDeployed: true,
    CreatedDate: "2026-12-01T10:05:00.000Z",
    Description: "Automatic deployment",
  }
  assert.deepEqual(toDeployment(deployment), {
    id: "d1",
    status: "DEPLOYED",
    autoDeployed: true,
    created: "2026-12-01T10:05:00.000Z",
    description: "Automatic deployment",
  })
  assert.deepEqual(toDeployment({}), {
    id: "",
    status: "",
    autoDeployed: false,
    created: "",
    description: "",
  })
})

test("a stage's invoke URL has its name, except $default's", () => {
  assert.equal(apiInvokeUrl(endpoint, "$default"), endpoint)
  assert.equal(apiInvokeUrl(endpoint, "prod"), `${endpoint}/prod`)
})

test("curl sends what a route matches", () => {
  const url = `${endpoint}/prod`
  assert.equal(apiCurlExample(url, "$default"), `curl -k ${url}/`)
  assert.equal(apiCurlExample(url, "GET /hello"), `curl -k ${url}/hello`)
  assert.equal(apiCurlExample(url, "ANY /items/{id}"), `curl -k ${url}/items/{id}`)
  assert.equal(apiCurlExample(url, "POST /orders"), `curl -k -X POST ${url}/orders`)
})
