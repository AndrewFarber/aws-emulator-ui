import type { useNavigate } from "@tanstack/react-router"

type Navigate = ReturnType<typeof useNavigate>

/** Opens the app's own page for a resource, from its physical ID. */
type OpenResource = (navigate: Navigate, physicalId: string) => void

/** The last part of a URL path or an ARN: a queue's name, a topic's name. */
function lastPart(id: string, separator: string): string {
  return id.slice(id.lastIndexOf(separator) + 1)
}

/**
 * The resource types that have a page of their own in the app, and how each
 * one's physical ID leads there. A type not listed here has no page.
 */
export const resourcePages: Record<string, OpenResource> = {
  // A queue's physical ID is its URL; the page wants its name.
  "AWS::SQS::Queue": (navigate, id) =>
    navigate({ to: "/sqs/$queue", params: { queue: lastPart(id, "/") } }),
  // A topic's physical ID is its ARN; the page wants its name.
  "AWS::SNS::Topic": (navigate, id) =>
    navigate({ to: "/sns/topics/$topic", params: { topic: lastPart(id, ":") } }),
  "AWS::S3::Bucket": (navigate, id) => navigate({ to: "/s3/$bucket", params: { bucket: id } }),
  "AWS::Lambda::Function": (navigate, id) => navigate({ to: "/lambda/$fn", params: { fn: id } }),
  "AWS::KMS::Key": (navigate, id) => navigate({ to: "/kms/keys/$key", params: { key: id } }),
  "AWS::Logs::LogGroup": (navigate, id) =>
    navigate({ to: "/cloudwatchlogs/$group", params: { group: id } }),
  "AWS::IAM::Role": (navigate, id) => navigate({ to: "/iam/roles/$role", params: { role: id } }),
  "AWS::IAM::User": (navigate, id) => navigate({ to: "/iam/users/$user", params: { user: id } }),
  "AWS::Events::EventBus": (navigate, id) =>
    navigate({ to: "/eventbridge/$bus", params: { bus: id } }),
  "AWS::ECR::Repository": (navigate, id) =>
    navigate({ to: "/ecr/$repository", params: { repository: id } }),
}
