import { DatabaseIcon, InboxIcon, type LucideIcon } from "lucide-react"

/** A page of a service's own UI, as the left panel lists it. */
export interface ServicePage {
  label: string
  /** The route that opens it; routes under it count as this page too. */
  path: "/s3" | "/sqs"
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
]
