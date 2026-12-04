import {
  ActivityIcon,
  AlarmClockIcon,
  BellIcon,
  DatabaseIcon,
  GlobeIcon,
  InboxIcon,
  KeyRoundIcon,
  LockIcon,
  type LucideIcon,
  ScrollTextIcon,
  SlidersHorizontalIcon,
  WorkflowIcon,
} from "lucide-react"

/** A page of a service's own UI, as the left panel lists it. */
export interface ServicePage {
  label: string
  /** The route that opens it; routes under it count as this page too. */
  path:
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
    pages: [{ label: "Topics", path: "/sns" }],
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
    pages: [{ label: "Keys", path: "/kms" }],
  },
  {
    service: "eventbridge",
    label: "EventBridge",
    icon: WorkflowIcon,
    pages: [{ label: "Event buses", path: "/eventbridge" }],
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
    pages: [{ label: "Traces", path: "/xray" }],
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
]
