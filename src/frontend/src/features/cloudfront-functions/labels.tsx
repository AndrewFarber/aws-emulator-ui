import { Badge } from "@/components/ui/badge"

/** A function's status: UNPUBLISHED, UNASSOCIATED (published) or ASSOCIATED (in use). */
export function FunctionStatusBadge({ status }: { status: string }) {
  const variant = status === "ASSOCIATED" ? "default" : "outline"
  return <Badge variant={variant}>{status || "—"}</Badge>
}

/** A key value store's status: PROVISIONING, READY or FAILED. */
export function StoreStatusBadge({ status }: { status: string }) {
  if (status === "FAILED") return <Badge variant="destructive">{status}</Badge>
  if (status === "READY") return <Badge variant="outline">{status}</Badge>
  return <Badge variant="secondary">{status || "—"}</Badge>
}
