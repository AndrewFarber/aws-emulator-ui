// What an ARN or path says about who made an IAM resource.

/** Whether a managed policy belongs to AWS rather than this account. */
export function isAwsManaged(arn: string): boolean {
  return arn.startsWith("arn:aws:iam::aws:")
}

/** Whether AWS made a role for one of its services (a service-linked role). */
export function isServiceLinked(path: string): boolean {
  return path.startsWith("/aws-service-role/")
}
