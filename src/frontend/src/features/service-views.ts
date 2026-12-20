import {
  ActivityIcon,
  AlarmClockIcon,
  BadgeCheckIcon,
  BellIcon,
  BoxesIcon,
  CalendarClockIcon,
  CloudIcon,
  ContainerIcon,
  DatabaseIcon,
  DatabaseZapIcon,
  FingerprintIcon,
  GlobeIcon,
  HistoryIcon,
  InboxIcon,
  KeyRoundIcon,
  LayersIcon,
  LockIcon,
  type LucideIcon,
  MailIcon,
  NetworkIcon,
  RouteIcon,
  ScrollTextIcon,
  ServerIcon,
  ShieldBanIcon,
  ShieldIcon,
  ShipWheelIcon,
  SlidersHorizontalIcon,
  SplitIcon,
  TableIcon,
  UsersIcon,
  WavesIcon,
  WaypointsIcon,
  WebhookIcon,
  WorkflowIcon,
  ZapIcon,
} from "lucide-react"

/** A page of a service's own UI, as the left panel lists it. */
export interface ServicePage {
  label: string
  /** The route that opens it; routes under it count as this page too. */
  path:
    | "/ses/identities"
    | "/ses/sent"
    | "/ses/templates"
    | "/ses/configuration-sets"
    | "/ecr"
    | "/cloudtrail/events"
    | "/cloudtrail/trails"
    | "/lambda"
    | "/apigateway"
    | "/acm"
    | "/waf/acls"
    | "/waf/ipsets"
    | "/cloudfront/distributions"
    | "/cloudfront/functions"
    | "/cloudfront/kvs"
    | "/rds/databases"
    | "/dynamodb/tables"
    | "/dynamodb/partiql"
    | "/stepfunctions/state-machines"
    | "/kinesis/streams"
    | "/ecs/clusters"
    | "/ecs/task-definitions"
    | "/apigateway-rest/apis"
    | "/apigateway-rest/keys"
    | "/elb/load-balancers"
    | "/elb/target-groups"
    | "/eks/clusters"
    | "/scheduler/schedules"
    | "/scheduler/groups"
    | "/vpc/vpcs"
    | "/vpc/security-groups"
    | "/cloudformation/stacks"
    | "/cloudformation/deploy"
    | "/iam/users"
    | "/iam/roles"
    | "/iam/policies"
    | "/sts"
    | "/cognito"
    | "/s3"
    | "/sqs"
    | "/sns/topics"
    | "/sns/subscriptions"
    | "/secretsmanager"
    | "/ssm"
    | "/kms/keys"
    | "/kms/crypto"
    | "/eventbridge"
    | "/cloudwatchlogs"
    | "/xray/traces"
    | "/xray/groups"
    | "/xray/sampling-rules"
    | "/cloudwatch/alarms"
    | "/cloudwatch/metrics"
    | "/route53"
}

/**
 * A service's custom console: its own pages, beyond the generic console and
 * the catalog's operations. While the service is enabled, the left panel lists
 * it under its category (from the engine's catalog) by this label and icon,
 * with these pages after Console and Operations.
 * To add one: build it under features/<service>/, add its routes in
 * router.tsx, then add it here.
 */
export interface ServiceView {
  /** The service's ID in the catalog, such as "s3". */
  service: string
  /** Its name in the left panel, in place of its catalog name. */
  label: string
  icon: LucideIcon
  pages: ServicePage[]
}

export const serviceViews: ServiceView[] = [
  {
    service: "s3",
    label: "S3",
    icon: DatabaseIcon,
    pages: [{ label: "Buckets", path: "/s3" }],
  },
  {
    service: "sqs",
    label: "SQS",
    icon: InboxIcon,
    pages: [{ label: "Queues", path: "/sqs" }],
  },
  {
    service: "sns",
    label: "SNS",
    icon: BellIcon,
    pages: [
      { label: "Topics", path: "/sns/topics" },
      { label: "Subscriptions", path: "/sns/subscriptions" },
    ],
  },
  {
    service: "secretsmanager",
    label: "Secrets Manager",
    icon: KeyRoundIcon,
    pages: [{ label: "Secrets", path: "/secretsmanager" }],
  },
  {
    service: "ssm",
    label: "SSM",
    icon: SlidersHorizontalIcon,
    pages: [{ label: "Parameters", path: "/ssm" }],
  },
  {
    service: "kms",
    label: "KMS",
    icon: LockIcon,
    pages: [
      { label: "Keys", path: "/kms/keys" },
      { label: "Encrypt and decrypt", path: "/kms/crypto" },
    ],
  },
  {
    service: "eventbridge",
    label: "EventBridge",
    icon: WorkflowIcon,
    pages: [{ label: "Event buses", path: "/eventbridge" }],
  },
  {
    service: "kinesis",
    label: "Kinesis",
    icon: WavesIcon,
    pages: [{ label: "Data streams", path: "/kinesis/streams" }],
  },
  {
    service: "scheduler",
    label: "Scheduler",
    icon: CalendarClockIcon,
    pages: [
      { label: "Schedules", path: "/scheduler/schedules" },
      { label: "Schedule groups", path: "/scheduler/groups" },
    ],
  },
  {
    service: "sfn",
    label: "Step Functions",
    icon: RouteIcon,
    pages: [{ label: "State machines", path: "/stepfunctions/state-machines" }],
  },
  {
    service: "cloudwatchlogs",
    label: "CloudWatch Logs",
    icon: ScrollTextIcon,
    pages: [{ label: "Log groups", path: "/cloudwatchlogs" }],
  },
  {
    service: "xray",
    label: "X-Ray",
    icon: ActivityIcon,
    pages: [
      { label: "Traces", path: "/xray/traces" },
      { label: "Groups", path: "/xray/groups" },
      { label: "Sampling rules", path: "/xray/sampling-rules" },
    ],
  },
  {
    service: "cloudwatch",
    label: "CloudWatch",
    icon: AlarmClockIcon,
    pages: [
      { label: "Alarms", path: "/cloudwatch/alarms" },
      { label: "Metrics", path: "/cloudwatch/metrics" },
    ],
  },
  {
    service: "route53",
    label: "Route 53",
    icon: GlobeIcon,
    pages: [{ label: "Hosted zones", path: "/route53" }],
  },
  {
    service: "iam",
    label: "IAM",
    icon: ShieldIcon,
    pages: [
      { label: "Users", path: "/iam/users" },
      { label: "Roles", path: "/iam/roles" },
      { label: "Policies", path: "/iam/policies" },
    ],
  },
  {
    service: "sts",
    label: "STS",
    icon: FingerprintIcon,
    pages: [{ label: "Caller identity", path: "/sts" }],
  },
  {
    service: "cognitoidentityprovider",
    label: "Cognito",
    icon: UsersIcon,
    pages: [{ label: "User pools", path: "/cognito" }],
  },
  {
    service: "sesv2",
    label: "SES",
    icon: MailIcon,
    pages: [
      { label: "Identities", path: "/ses/identities" },
      { label: "Sending", path: "/ses/sent" },
      { label: "Templates", path: "/ses/templates" },
      { label: "Configuration sets", path: "/ses/configuration-sets" },
    ],
  },
  {
    service: "ecs",
    label: "ECS",
    icon: BoxesIcon,
    pages: [
      { label: "Clusters", path: "/ecs/clusters" },
      { label: "Task definitions", path: "/ecs/task-definitions" },
    ],
  },
  {
    service: "eks",
    label: "EKS",
    icon: ShipWheelIcon,
    pages: [{ label: "Clusters", path: "/eks/clusters" }],
  },
  {
    service: "ecr",
    label: "ECR",
    icon: ContainerIcon,
    pages: [{ label: "Repositories", path: "/ecr" }],
  },
  {
    service: "cloudtrail",
    label: "CloudTrail",
    icon: HistoryIcon,
    pages: [
      { label: "Event history", path: "/cloudtrail/events" },
      { label: "Trails", path: "/cloudtrail/trails" },
    ],
  },
  {
    service: "lambda",
    label: "Lambda",
    icon: ZapIcon,
    pages: [{ label: "Functions", path: "/lambda" }],
  },
  {
    service: "apigateway",
    label: "API Gateway REST",
    icon: WebhookIcon,
    pages: [
      { label: "REST APIs", path: "/apigateway-rest/apis" },
      { label: "API keys", path: "/apigateway-rest/keys" },
    ],
  },
  {
    service: "apigatewayv2",
    label: "API Gateway",
    icon: NetworkIcon,
    pages: [{ label: "HTTP APIs", path: "/apigateway" }],
  },
  {
    service: "acm",
    label: "ACM",
    icon: BadgeCheckIcon,
    pages: [{ label: "Certificates", path: "/acm" }],
  },
  {
    service: "wafv2",
    label: "WAF",
    icon: ShieldBanIcon,
    pages: [
      { label: "Web ACLs", path: "/waf/acls" },
      { label: "IP sets", path: "/waf/ipsets" },
    ],
  },
  {
    service: "cloudfront",
    label: "CloudFront",
    icon: CloudIcon,
    pages: [
      { label: "Distributions", path: "/cloudfront/distributions" },
      { label: "Functions", path: "/cloudfront/functions" },
    ],
  },
  {
    service: "cloudfrontkeyvaluestore",
    label: "KeyValueStore",
    icon: DatabaseZapIcon,
    pages: [{ label: "Key value stores", path: "/cloudfront/kvs" }],
  },
  {
    service: "rds",
    label: "RDS",
    icon: ServerIcon,
    pages: [{ label: "Databases", path: "/rds/databases" }],
  },
  {
    service: "dynamodb",
    label: "DynamoDB",
    icon: TableIcon,
    pages: [
      { label: "Tables", path: "/dynamodb/tables" },
      { label: "PartiQL editor", path: "/dynamodb/partiql" },
    ],
  },
  {
    service: "elasticloadbalancingv2",
    label: "ELB",
    icon: SplitIcon,
    pages: [
      { label: "Load balancers", path: "/elb/load-balancers" },
      { label: "Target groups", path: "/elb/target-groups" },
    ],
  },
  {
    service: "ec2",
    label: "VPC",
    icon: WaypointsIcon,
    pages: [
      { label: "VPCs", path: "/vpc/vpcs" },
      { label: "Security groups", path: "/vpc/security-groups" },
    ],
  },
  {
    service: "cloudformation",
    label: "CloudFormation",
    icon: LayersIcon,
    pages: [
      { label: "Stacks", path: "/cloudformation/stacks" },
      { label: "Deploy", path: "/cloudformation/deploy" },
    ],
  },
]
