import type { ApiIntegration } from "@/api/apigateway/client"

/** A Lambda function's name, from its ARN (arn:aws:lambda:<region>:<account>:function:<name>). */
function functionName(arn: string): string {
  const parts = arn.split(":")
  return parts[6] ?? arn
}

/** An integration as people read it: "Lambda my-fn", "HTTP https://…", or its type and URI. */
export function integrationLabel(integration: ApiIntegration): string {
  if (integration.type === "AWS_PROXY" && integration.uri.startsWith("arn:aws:lambda:")) {
    return `Lambda ${functionName(integration.uri)}`
  }
  if (integration.type === "HTTP_PROXY") {
    return `HTTP ${integration.uri}`
  }
  return `${integration.type} ${integration.uri}`
}
