import { Badge } from "@/components/ui/badge"

/** How the UI names each certificate status ACM reports. */
const statusLabels: Record<string, string> = {
  PENDING_VALIDATION: "Pending validation",
  ISSUED: "Issued",
  INACTIVE: "Inactive",
  EXPIRED: "Expired",
  VALIDATION_TIMED_OUT: "Validation timed out",
  REVOKED: "Revoked",
  FAILED: "Failed",
  SUCCESS: "Success",
}

/** The statuses that end a certificate's life, or a name's validation, badly. */
const badStatuses = ["EXPIRED", "VALIDATION_TIMED_OUT", "REVOKED", "FAILED"]

/** A certificate's (or one name's validation) status in words. */
export function statusLabel(status: string): string {
  return statusLabels[status] ?? (status || "Unknown")
}

/** A certificate's (or one name's validation) status as a badge. */
export function StatusBadge({ status }: { status: string }) {
  const label = statusLabel(status)
  if (status === "ISSUED" || status === "SUCCESS") {
    return <Badge>{label}</Badge>
  }
  if (badStatuses.includes(status)) {
    return <Badge variant="destructive">{label}</Badge>
  }
  return <Badge variant="secondary">{label}</Badge>
}

/** How the UI names each type of certificate. */
const typeLabels: Record<string, string> = {
  AMAZON_ISSUED: "Amazon issued",
  IMPORTED: "Imported",
  PRIVATE: "Private",
}

/** A certificate's type in words, e.g. "Amazon issued". */
export function typeLabel(type: string): string {
  return typeLabels[type] ?? type
}

/** "Yes" or "No". */
export function yesNo(value: boolean): string {
  return value ? "Yes" : "No"
}
