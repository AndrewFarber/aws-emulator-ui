import {
  ActivityIcon,
  AlarmClockIcon,
  BadgeCheckIcon,
  BellIcon,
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
  ScrollTextIcon,
  ServerIcon,
  ShieldBanIcon,
  ShieldIcon,
  SlidersHorizontalIcon,
  UsersIcon,
  WaypointsIcon,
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
    | "/vpc/vpcs"
    | "/vpc/security-groups"
    | "/cloudformation/stacks"
    | "/iam/users"
    | "/iam/roles"
    | "/iam/policies"
    | "/sts"
    | "/cognito"
    | "/s3"
    | "/sqs"
    | "/sns"
    | "/secretsmanager"
    | "/ssm"
    | "/kms"
    | "/eventbridge"
    | "/cloudwatchlogs"
    | "/xray"
    | "/cloudwatch/alarms"
    | "/cloudwatch/metrics"
    | "/route53"
}

/** The left panel's sections, in the order it shows them. */
export const serviceSections = [
  "Compute & API",
  "Data & storage",
  "Edge, network & security",
  "Identity & messaging",
  "Containers & CI",
  "Observability",
] as const

/** The section of the left panel a service is listed under. */
export type ServiceSection = (typeof serviceSections)[number]

/**
 * A service with its own UI, beyond the catalog's operations and call panel.
 * To add one: build it under features/<service>/, add its routes in
 * router.tsx, then add it here so the left panel lists it.
 */
export interface ServiceView {
  /** The service's ID in the catalog, such as "s3". */
  service: string
  label: string
  icon: LucideIcon
  section: ServiceSection
  pages: ServicePage[]
}

export const serviceViews: ServiceView[] = [
  {
    service: "s3",
    label: "S3",
    icon: DatabaseIcon,
    section: "Data & storage",
    pages: [{ label: "Buckets", path: "/s3" }],
  },
  {
    service: "sqs",
    label: "SQS",
    icon: InboxIcon,
    section: "Compute & API",
    pages: [{ label: "Queues", path: "/sqs" }],
  },
  {
    service: "sns",
    label: "SNS",
    icon: BellIcon,
    section: "Identity & messaging",
    pages: [{ label: "Topics", path: "/sns" }],
  },
  {
    service: "secretsmanager",
    label: "Secrets Manager",
    icon: KeyRoundIcon,
    section: "Data & storage",
    pages: [{ label: "Secrets", path: "/secretsmanager" }],
  },
  {
    service: "ssm",
    label: "SSM",
    icon: SlidersHorizontalIcon,
    section: "Data & storage",
    pages: [{ label: "Parameters", path: "/ssm" }],
  },
  {
    service: "kms",
    label: "KMS",
    icon: LockIcon,
    section: "Data & storage",
    pages: [{ label: "Keys", path: "/kms" }],
  },
  {
    service: "eventbridge",
    label: "EventBridge",
    icon: WorkflowIcon,
    section: "Compute & API",
    pages: [{ label: "Event buses", path: "/eventbridge" }],
  },
  {
    service: "cloudwatchlogs",
    label: "CloudWatch Logs",
    icon: ScrollTextIcon,
    section: "Observability",
    pages: [{ label: "Log groups", path: "/cloudwatchlogs" }],
  },
  {
    service: "xray",
    label: "X-Ray",
    icon: ActivityIcon,
    section: "Observability",
    pages: [{ label: "Traces", path: "/xray" }],
  },
  {
    service: "cloudwatch",
    label: "CloudWatch",
    icon: AlarmClockIcon,
    section: "Observability",
    pages: [
      { label: "Alarms", path: "/cloudwatch/alarms" },
      { label: "Metrics", path: "/cloudwatch/metrics" },
    ],
  },
  {
    service: "route53",
    label: "Route 53",
    icon: GlobeIcon,
    section: "Edge, network & security",
    pages: [{ label: "Hosted zones", path: "/route53" }],
  },
  {
    service: "iam",
    label: "IAM",
    icon: ShieldIcon,
    section: "Edge, network & security",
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
    section: "Edge, network & security",
    pages: [{ label: "Caller identity", path: "/sts" }],
  },
  {
    service: "cognitoidentityprovider",
    label: "Cognito",
    icon: UsersIcon,
    section: "Identity & messaging",
    pages: [{ label: "User pools", path: "/cognito" }],
  },
  {
    service: "sesv2",
    label: "SES",
    icon: MailIcon,
    section: "Identity & messaging",
    pages: [
      { label: "Identities", path: "/ses/identities" },
      { label: "Sending", path: "/ses/sent" },
    ],
  },
  {
    service: "ecr",
    label: "ECR",
    icon: ContainerIcon,
    section: "Containers & CI",
    pages: [{ label: "Repositories", path: "/ecr" }],
  },
  {
    service: "cloudtrail",
    label: "CloudTrail",
    icon: HistoryIcon,
    section: "Observability",
    pages: [
      { label: "Event history", path: "/cloudtrail/events" },
      { label: "Trails", path: "/cloudtrail/trails" },
    ],
  },
  {
    service: "lambda",
    label: "Lambda",
    icon: ZapIcon,
    section: "Compute & API",
    pages: [{ label: "Functions", path: "/lambda" }],
  },
  {
    service: "apigatewayv2",
    label: "API Gateway",
    icon: NetworkIcon,
    section: "Compute & API",
    pages: [{ label: "HTTP APIs", path: "/apigateway" }],
  },
  {
    service: "acm",
    label: "ACM",
    icon: BadgeCheckIcon,
    section: "Edge, network & security",
    pages: [{ label: "Certificates", path: "/acm" }],
  },
  {
    service: "wafv2",
    label: "WAF",
    icon: ShieldBanIcon,
    section: "Edge, network & security",
    pages: [
      { label: "Web ACLs", path: "/waf/acls" },
      { label: "IP sets", path: "/waf/ipsets" },
    ],
  },
  {
    service: "cloudfront",
    label: "CloudFront",
    icon: CloudIcon,
    section: "Edge, network & security",
    pages: [
      { label: "Distributions", path: "/cloudfront/distributions" },
      { label: "Functions", path: "/cloudfront/functions" },
    ],
  },
  {
    service: "cloudfrontkeyvaluestore",
    label: "KeyValueStore",
    icon: DatabaseZapIcon,
    section: "Edge, network & security",
    pages: [{ label: "Key value stores", path: "/cloudfront/kvs" }],
  },
  {
    service: "rds",
    label: "RDS",
    icon: ServerIcon,
    section: "Data & storage",
    pages: [{ label: "Databases", path: "/rds/databases" }],
  },
  {
    service: "ec2",
    label: "VPC",
    icon: WaypointsIcon,
    section: "Edge, network & security",
    pages: [
      { label: "VPCs", path: "/vpc/vpcs" },
      { label: "Security groups", path: "/vpc/security-groups" },
    ],
  },
  {
    service: "cloudformation",
    label: "CloudFormation",
    icon: LayersIcon,
    section: "Containers & CI",
    pages: [{ label: "Stacks", path: "/cloudformation/stacks" }],
  },
]
