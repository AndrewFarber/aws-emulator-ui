import type { SesIdentityType } from "@/api/ses/client"
import { Badge } from "@/components/ui/badge"

/** How the UI names each kind of email identity. */
const identityTypeLabels: Record<SesIdentityType, string> = {
  EMAIL_ADDRESS: "Email address",
  DOMAIN: "Domain",
  MANAGED_DOMAIN: "Managed domain",
}

/** An identity's type in words, e.g. "Email address". */
export function identityTypeLabel(type: SesIdentityType): string {
  return identityTypeLabels[type] ?? type
}

/** How the UI names each verification status SES reports. */
const verificationLabels: Record<string, string> = {
  SUCCESS: "Verified",
  PENDING: "Pending",
  FAILED: "Failed",
  TEMPORARY_FAILURE: "Temporary failure",
  NOT_STARTED: "Not started",
}

/** A verification (or DKIM) status as a badge: verified, pending or failed. */
export function VerificationBadge({ status }: { status: string }) {
  const label = verificationLabels[status] ?? (status || "Unknown")
  if (status === "SUCCESS") {
    return <Badge>{label}</Badge>
  }
  if (status === "FAILED" || status === "TEMPORARY_FAILURE") {
    return <Badge variant="destructive">{label}</Badge>
  }
  return <Badge variant="secondary">{label}</Badge>
}

/** "Yes" or "No". */
export function yesNo(value: boolean): string {
  return value ? "Yes" : "No"
}
