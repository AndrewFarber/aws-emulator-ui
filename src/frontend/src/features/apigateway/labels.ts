import type { ApiIntegration } from "@/api/apigateway/client"
import { lambdaFunctionName } from "../../api/lambda/map.ts"

/** An integration as people read it: "Lambda my-fn", "HTTP https://…", or its type and URI. */
export function integrationLabel(integration: ApiIntegration): string {
  if (integration.type === "AWS_PROXY" && integration.uri.startsWith("arn:aws:lambda:")) {
    return `Lambda ${lambdaFunctionName(integration.uri) ?? integration.uri}`
  }
  if (integration.type === "HTTP_PROXY") {
    return `HTTP ${integration.uri}`
  }
  return `${integration.type} ${integration.uri}`
}
