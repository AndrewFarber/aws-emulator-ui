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
  // A nested stack's physical ID is its ARN, which the stack page accepts.
  "AWS::CloudFormation::Stack": (navigate, id) =>
    navigate({ to: "/cloudformation/stacks/$stack", params: { stack: id } }),
  // A secret's physical ID is its ARN, which Secrets Manager accepts as its ID.
  "AWS::SecretsManager::Secret": (navigate, id) =>
    navigate({ to: "/secretsmanager/$secret", params: { secret: id } }),
  "AWS::EC2::VPC": (navigate, id) => navigate({ to: "/vpc/vpcs/$vpc", params: { vpc: id } }),
  "AWS::EC2::SecurityGroup": (navigate, id) =>
    navigate({ to: "/vpc/security-groups/$group", params: { group: id } }),
  "AWS::Route53::HostedZone": (navigate, id) =>
    navigate({ to: "/route53/$zone", params: { zone: id } }),
  "AWS::Cognito::UserPool": (navigate, id) =>
    navigate({ to: "/cognito/$pool", params: { pool: id } }),
  "AWS::CertificateManager::Certificate": (navigate, id) =>
    navigate({ to: "/acm/$certificate", params: { certificate: id } }),
  "AWS::ApiGatewayV2::Api": (navigate, id) =>
    navigate({ to: "/apigateway/$api", params: { api: id } }),
  "AWS::CloudWatch::Alarm": (navigate, id) =>
    navigate({ to: "/cloudwatch/alarms/$alarm", params: { alarm: id } }),
  "AWS::RDS::DBInstance": (navigate, id) =>
    navigate({ to: "/rds/databases/$db", params: { db: id } }),
  "AWS::CloudFront::Distribution": (navigate, id) =>
    navigate({ to: "/cloudfront/distributions/$distribution", params: { distribution: id } }),
  "AWS::CloudTrail::Trail": (navigate, id) =>
    navigate({ to: "/cloudtrail/trails/$trail", params: { trail: id } }),
  "AWS::SES::EmailIdentity": (navigate, id) =>
    navigate({ to: "/ses/identities/$identity", params: { identity: id } }),
}
