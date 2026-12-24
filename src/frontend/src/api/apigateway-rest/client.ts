// API Gateway's REST APIs: their calls through the engine, with the AWS SDK's own types.

import type { RegionParams } from "@/api/types"
import { base64ToText, sdkCall, textToBase64 } from "../client"
import type { APIGateway, Jsonified } from "../sdk"
import {
  type ApiKey,
  apiKey,
  type Deployment,
  deployment,
  type Resource,
  type RestApi,
  resources,
  restApi,
  type Stage,
  stage,
  type TestResult,
  testResult,
  type UsagePlan,
  usagePlan,
} from "./map"

/** One API Gateway call, its input and output typed by the SDK. */
function agCall<Input, Output>(where: RegionParams, operation: string, input: Jsonified<Input>) {
  return sdkCall<Input, Output>(where, "apigateway", operation, input)
}

/** Reads every page of a list that pages by `position`. */
async function allPages<Item>(
  read: (
    position: string | undefined,
  ) => Promise<{ items?: Item[]; item?: Item[]; position?: string }>,
): Promise<Item[]> {
  const items: Item[] = []
  let position: string | undefined
  do {
    const page = await read(position)
    items.push(...(page.items ?? page.item ?? []))
    position = page.position
  } while (position)
  return items
}

/** A test call of one method. */
export type MethodCall = {
  resourceId: string
  httpMethod: string
  pathWithQueryString: string
  headers: Record<string, string>
  body: string
}

export const restApis = {
  async list(where: RegionParams): Promise<RestApi[]> {
    const items = await allPages((position) =>
      agCall<APIGateway.GetRestApisRequest, APIGateway.RestApis>(where, "GetRestApis", {
        limit: 500,
        ...(position && { position }),
      }),
    )
    return items.map(restApi).sort((a, b) => a.name.localeCompare(b.name))
  },

  async get(where: RegionParams, id: string): Promise<RestApi> {
    const out = await agCall<APIGateway.GetRestApiRequest, APIGateway.RestApi>(
      where,
      "GetRestApi",
      { restApiId: id },
    )
    return restApi(out)
  },

  async delete(where: RegionParams, id: string): Promise<void> {
    await agCall<APIGateway.DeleteRestApiRequest, object>(where, "DeleteRestApi", {
      restApiId: id,
    })
  },

  /** Creates an API from an OpenAPI or Swagger document (JSON or YAML); returns its ID. */
  async import(where: RegionParams, document: string): Promise<string> {
    const out = await agCall<APIGateway.ImportRestApiRequest, APIGateway.RestApi>(
      where,
      "ImportRestApi",
      { body: textToBase64(document) },
    )
    return out.id ?? ""
  },

  /** Every resource with its methods and their integrations. */
  async resources(where: RegionParams, id: string): Promise<Resource[]> {
    const items = await allPages((position) =>
      agCall<APIGateway.GetResourcesRequest, APIGateway.Resources>(where, "GetResources", {
        restApiId: id,
        embed: ["methods"],
        limit: 500,
        ...(position && { position }),
      }),
    )
    return resources(items)
  },

  async test(where: RegionParams, id: string, call: MethodCall): Promise<TestResult> {
    const out = await agCall<
      APIGateway.TestInvokeMethodRequest,
      APIGateway.TestInvokeMethodResponse
    >(where, "TestInvokeMethod", {
      restApiId: id,
      resourceId: call.resourceId,
      httpMethod: call.httpMethod,
      pathWithQueryString: call.pathWithQueryString,
      ...(Object.keys(call.headers).length > 0 && { headers: call.headers }),
      ...(call.body !== "" && { body: call.body }),
    })
    return testResult(out)
  },

  async stages(where: RegionParams, id: string): Promise<Stage[]> {
    const out = await agCall<APIGateway.GetStagesRequest, APIGateway.Stages>(where, "GetStages", {
      restApiId: id,
    })
    return (out.item ?? []).map(stage).sort((a, b) => a.name.localeCompare(b.name))
  },

  async deployments(where: RegionParams, id: string): Promise<Deployment[]> {
    const items = await allPages((position) =>
      agCall<APIGateway.GetDeploymentsRequest, APIGateway.Deployments>(where, "GetDeployments", {
        restApiId: id,
        limit: 500,
        ...(position && { position }),
      }),
    )
    return items.map(deployment).sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))
  },

  /** Deploys the API as it is now to a stage, making the stage when it's new. */
  async deploy(
    where: RegionParams,
    id: string,
    stageName: string,
    description: string,
  ): Promise<void> {
    await agCall<APIGateway.CreateDeploymentRequest, APIGateway.Deployment>(
      where,
      "CreateDeployment",
      { restApiId: id, stageName, ...(description && { description }) },
    )
  },

  /** A stage exported as OpenAPI 3 JSON, indented. */
  async export(where: RegionParams, id: string, stageName: string): Promise<string> {
    const out = await agCall<APIGateway.GetExportRequest, APIGateway.ExportResponse>(
      where,
      "GetExport",
      { restApiId: id, stageName, exportType: "oas30", accepts: "application/json" },
    )
    const text = base64ToText(out.body ?? "") ?? ""
    try {
      return JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      return text
    }
  },

  async apiKeys(where: RegionParams): Promise<ApiKey[]> {
    const items = await allPages((position) =>
      agCall<APIGateway.GetApiKeysRequest, APIGateway.ApiKeys>(where, "GetApiKeys", {
        includeValues: true,
        limit: 500,
        ...(position && { position }),
      }),
    )
    return items.map(apiKey).sort((a, b) => a.name.localeCompare(b.name))
  },

  async createApiKey(where: RegionParams, name: string): Promise<string> {
    const out = await agCall<APIGateway.CreateApiKeyRequest, APIGateway.ApiKey>(
      where,
      "CreateApiKey",
      { name, enabled: true },
    )
    return out.id ?? ""
  },

  async deleteApiKey(where: RegionParams, id: string): Promise<void> {
    await agCall<APIGateway.DeleteApiKeyRequest, object>(where, "DeleteApiKey", { apiKey: id })
  },

  async usagePlans(where: RegionParams): Promise<UsagePlan[]> {
    const items = await allPages((position) =>
      agCall<APIGateway.GetUsagePlansRequest, APIGateway.UsagePlans>(where, "GetUsagePlans", {
        limit: 500,
        ...(position && { position }),
      }),
    )
    return items.map(usagePlan).sort((a, b) => a.name.localeCompare(b.name))
  },

  /** The IDs of a usage plan's keys. */
  async planKeys(where: RegionParams, planId: string): Promise<string[]> {
    const items = await allPages((position) =>
      agCall<APIGateway.GetUsagePlanKeysRequest, APIGateway.UsagePlanKeys>(
        where,
        "GetUsagePlanKeys",
        { usagePlanId: planId, limit: 500, ...(position && { position }) },
      ),
    )
    return items.map((k) => k.id ?? "")
  },

  async addKeyToPlan(where: RegionParams, planId: string, keyId: string): Promise<void> {
    await agCall<APIGateway.CreateUsagePlanKeyRequest, APIGateway.UsagePlanKey>(
      where,
      "CreateUsagePlanKey",
      { usagePlanId: planId, keyId, keyType: "API_KEY" },
    )
  },
}
