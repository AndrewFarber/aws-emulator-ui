// A REST API's page has tabs; the tab shown is in the URL (?tab=stages), so a
// reload or a link keeps it. Plain functions, no React, so `just test-frontend`
// tests them under plain Node.

/** A REST API page's tabs, in the order they show; Resources is the default. */
export const restApiTabs = [
  { value: "resources", label: "Resources" },
  { value: "stages", label: "Stages" },
] as const

export type RestApiTab = (typeof restApiTabs)[number]["value"]

/** A REST API page's search: the tab, unless it's the default. */
export type RestApiSearch = { tab?: Exclude<RestApiTab, "resources"> }

/** Whether a value names one of a REST API page's tabs. */
export function isRestApiTab(value: unknown): value is RestApiTab {
  return restApiTabs.some((tab) => tab.value === value)
}

/** The router's check of a REST API page's search: anything but another tab means Resources. */
export function restApiSearch(search: Record<string, unknown>): RestApiSearch {
  const tab = search.tab
  return isRestApiTab(tab) && tab !== "resources" ? { tab } : {}
}

/** An OpenAPI document to start from: GET /hello/{name}, answered by a mock. */
export const starterOpenApi = JSON.stringify(
  {
    openapi: "3.0.1",
    info: { title: "hello", version: "1" },
    paths: {
      "/hello/{name}": {
        get: {
          parameters: [{ name: "name", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "A greeting" } },
          "x-amazon-apigateway-integration": {
            type: "mock",
            requestTemplates: { "application/json": '{"statusCode": 200}' },
            responses: {
              default: {
                statusCode: "200",
                responseTemplates: {
                  "application/json": '{"hello": "$input.params(\'name\')"}',
                },
              },
            },
          },
        },
      },
    },
  },
  null,
  2,
)
