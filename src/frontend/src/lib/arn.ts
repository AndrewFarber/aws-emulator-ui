// Amazon Resource Names: arn:partition:service:region:account:resource, read
// for the parts the consoles show. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

/** The account an ARN belongs to; "" when it has none. */
export function arnAccount(arn: string): string {
  return arn.split(":")[4] ?? ""
}

/**
 * The name at the end of an ARN's resource: after its last "/" when it has
 * one (a role with a path, a certificate, an ECS task definition "web:3"),
 * else after its last ":" (a queue, a topic). Lambda's qualified function
 * ARNs end in their alias, so read those with lambdaFunctionName.
 */
export function arnName(arn: string): string {
  const resource = arn.split(":").slice(5).join(":") || arn
  const slash = resource.lastIndexOf("/")
  return slash >= 0 ? resource.slice(slash + 1) : resource.slice(resource.lastIndexOf(":") + 1)
}
