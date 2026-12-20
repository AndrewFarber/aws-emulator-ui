// The AWS SDK's own input and output types, for the UI's custom consoles.
// Types only: nothing here runs, and nothing from the SDK reaches the UI's
// bundle. Calls carry JSON, so wrap a type in Jsonified to get what crosses.

export type * as ACM from "@aws-sdk/client-acm"
export type * as APIGateway from "@aws-sdk/client-api-gateway"
export type * as ApiGatewayV2 from "@aws-sdk/client-apigatewayv2"
export type * as CloudFormation from "@aws-sdk/client-cloudformation"
export type * as CloudFront from "@aws-sdk/client-cloudfront"
export type * as CloudFrontKeyValueStore from "@aws-sdk/client-cloudfront-keyvaluestore"
export type * as CloudTrail from "@aws-sdk/client-cloudtrail"
export type * as CloudWatch from "@aws-sdk/client-cloudwatch"
export type * as CloudWatchLogs from "@aws-sdk/client-cloudwatch-logs"
export type * as CognitoIdentityProvider from "@aws-sdk/client-cognito-identity-provider"
export type * as DynamoDB from "@aws-sdk/client-dynamodb"
export type * as EC2 from "@aws-sdk/client-ec2"
export type * as ECR from "@aws-sdk/client-ecr"
export type * as ECS from "@aws-sdk/client-ecs"
export type * as EKS from "@aws-sdk/client-eks"
export type * as ElasticLoadBalancingV2 from "@aws-sdk/client-elastic-load-balancing-v2"
export type * as EventBridge from "@aws-sdk/client-eventbridge"
export type * as IAM from "@aws-sdk/client-iam"
export type * as Kinesis from "@aws-sdk/client-kinesis"
export type * as KMS from "@aws-sdk/client-kms"
export type * as Lambda from "@aws-sdk/client-lambda"
export type * as RDS from "@aws-sdk/client-rds"
export type * as Route53 from "@aws-sdk/client-route-53"
export type * as S3 from "@aws-sdk/client-s3"
export type * as Scheduler from "@aws-sdk/client-scheduler"
export type * as SecretsManager from "@aws-sdk/client-secrets-manager"
export type * as SESv2 from "@aws-sdk/client-sesv2"
export type * as SFN from "@aws-sdk/client-sfn"
export type * as SNS from "@aws-sdk/client-sns"
export type * as SQS from "@aws-sdk/client-sqs"
export type * as SSM from "@aws-sdk/client-ssm"
export type * as STS from "@aws-sdk/client-sts"
export type * as WAFV2 from "@aws-sdk/client-wafv2"
export type * as XRay from "@aws-sdk/client-xray"

/**
 * A type as it crosses in a call: timestamps as ISO 8601 strings and blobs as
 * base64, the way the engine converts them (src/calls/shapes.ts).
 */
export type Jsonified<T> = T extends Date
  ? string
  : T extends Uint8Array
    ? string
    : T extends readonly (infer Item)[]
      ? Jsonified<Item>[]
      : T extends object
        ? { [Key in keyof T]: Jsonified<T[Key]> }
        : T
