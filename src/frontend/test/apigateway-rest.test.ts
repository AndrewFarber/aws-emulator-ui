// API Gateway REST APIs: outputs in the console's shapes, and requests built from its form.

import assert from "node:assert/strict"
import { test } from "node:test"

import { resources, usagePlan } from "../src/api/apigateway-rest/map.ts"
import {
  curlCommand,
  fillPath,
  pathParameters,
  pathWithQuery,
  stageUrl,
} from "../src/api/apigateway-rest/requests.ts"
import { restApiSearch, starterOpenApi } from "../src/features/apigateway-rest/rest-api-tabs.ts"
import { parseHeaders } from "../src/lib/headers.ts"

test("resources sort by path, with depth, and methods in the usual order", () => {
  const tree = resources([
    {
      id: "b",
      path: "/items/{id}",
      resourceMethods: { GET: { methodIntegration: { type: "AWS_PROXY" } } },
    },
    { id: "r", path: "/" },
    {
      id: "a",
      path: "/items",
      resourceMethods: {
        OPTIONS: { methodIntegration: { type: "MOCK" } },
        POST: { apiKeyRequired: true, methodIntegration: { type: "MOCK" } },
        GET: { authorizationType: "NONE", methodIntegration: { type: "AWS_PROXY", uri: "arn:x" } },
      },
    },
  ])
  assert.deepEqual(
    tree.map((r) => [r.path, r.depth, r.methods.map((m) => m.httpMethod)]),
    [
      ["/", 0, []],
      ["/items", 1, ["GET", "POST", "OPTIONS"]],
      ["/items/{id}", 2, ["GET"]],
    ],
  )
  assert.equal(tree[1].methods[1].apiKeyRequired, true)
  assert.deepEqual(tree[1].methods[0].integration, { type: "AWS_PROXY", uri: "arn:x" })
})

test("path parameters fill in, encoded; a greedy one keeps its slashes", () => {
  assert.deepEqual(pathParameters("/items/{id}/{proxy+}"), [
    { name: "id", greedy: false },
    { name: "proxy", greedy: true },
  ])
  assert.equal(
    fillPath("/items/{id}/{proxy+}", { id: "a b", proxy: "x/y z" }),
    "/items/a%20b/x/y%20z",
  )
  assert.equal(fillPath("/items/{id}", {}), undefined)
  assert.equal(fillPath("/items", {}), "/items")
})

test("a query string joins the path with one question mark", () => {
  assert.equal(pathWithQuery("/items/42", "?x=1&y=2"), "/items/42?x=1&y=2")
  assert.equal(pathWithQuery("/items/42", " "), "/items/42")
})

test("headers are read one a line, name and value trimmed", () => {
  assert.deepEqual(parseHeaders("x-api-key: abc\nAccept:application/json\nnot a header\n"), {
    "x-api-key": "abc",
    Accept: "application/json",
  })
})

test("a stage is served under /_aws/execute-api; curl quotes what it sends", () => {
  const url = `${stageUrl("https://127.0.0.1:9297/", "qj5umjfpzp", "dev")}/items/42`
  assert.equal(url, "https://127.0.0.1:9297/_aws/execute-api/qj5umjfpzp/dev/items/42")
  assert.equal(curlCommand("GET", url, {}, ""), `curl -k ${url}`)
  assert.equal(
    curlCommand("POST", `${url}?a=1&b=2`, { "x-api-key": "k" }, `{"it's": 1}`),
    `curl -k -X POST -H 'x-api-key: k' --data '{"it'\\''s": 1}' '${url}?a=1&b=2'`,
  )
})

test("a usage plan keeps its API stages", () => {
  const plan = usagePlan({
    id: "p",
    name: "basic",
    apiStages: [{ apiId: "qj5umjfpzp", stage: "dev" }, {}],
    quota: { limit: 1000, period: "MONTH" },
  })
  assert.deepEqual(plan, {
    id: "p",
    name: "basic",
    stages: [
      { apiId: "qj5umjfpzp", stage: "dev" },
      { apiId: "", stage: "" },
    ],
  })
})

test("the starter OpenAPI document has a mock GET with a path parameter", () => {
  const doc = JSON.parse(starterOpenApi)
  assert.equal(doc.paths["/hello/{name}"].get["x-amazon-apigateway-integration"].type, "mock")
  assert.deepEqual(restApiSearch({ tab: "stages" }), { tab: "stages" })
  assert.deepEqual(restApiSearch({ tab: "resources" }), {})
})
