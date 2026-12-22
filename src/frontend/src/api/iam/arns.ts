// What an ARN or path says about who made an IAM resource, and the lists' name filter.

/** Whether a managed policy belongs to AWS rather than this account. */
export function isAwsManaged(arn: string): boolean {
  return arn.startsWith("arn:aws:iam::aws:")
}

/** Whether AWS made a role for one of its services (a service-linked role). */
export function isServiceLinked(path: string): boolean {
  return path.startsWith("/aws-service-role/")
}

/** Whether a name contains the filter's text, ignoring case; an empty filter matches all. */
export function nameMatches(name: string, filter: string): boolean {
  return name.toLowerCase().includes(filter.trim().toLowerCase())
}
