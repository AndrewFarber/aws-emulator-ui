import type { Vpc } from "@/api/vpc/client"
import { useVpcInternetGateways, useVpcRouteTables, useVpcSubnets } from "@/api/vpc/queries"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { kindCounts, mapColumns, type SubnetKind } from "./network-map"

const kindLabels: Record<SubnetKind, string> = {
  public: "Public",
  private: "Private",
  isolated: "Isolated",
}

const kindHelp: Record<SubnetKind, string> = {
  public: "Its default route goes to an internet gateway.",
  private: "Its default route goes out through a NAT gateway or another target.",
  isolated: "No default route: it reaches only the VPC and its endpoints.",
}

/**
 * The VPC as a map: its internet gateways, then its subnets in columns by
 * availability zone, each marked public, private or isolated from the route
 * table that applies to it, with that table and its next hops.
 */
export function MapSection({ instance, vpc }: { instance: string; vpc: Vpc }) {
  const subnets = useVpcSubnets(instance, vpc.id)
  const tables = useVpcRouteTables(instance, vpc.id)
  const gateways = useVpcInternetGateways(instance, vpc.id)

  if (subnets.isPending || tables.isPending) return <Skeleton className="h-32" />
  const failed = subnets.error ?? tables.error
  if (failed) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read the VPC&apos;s subnets and route tables</AlertTitle>
        <AlertDescription>{errorMessage(failed)}</AlertDescription>
      </Alert>
    )
  }
  const columns = mapColumns(subnets.data ?? [], tables.data ?? [])
  const counts = kindCounts(columns)
  const igws = gateways.data ?? []

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {columns.length === 0
          ? "No subnets yet."
          : `${counts.public} public, ${counts.private} private, ${counts.isolated} isolated, across ${columns.length} availability ${columns.length === 1 ? "zone" : "zones"}.`}{" "}
        {igws.length === 0
          ? "No internet gateway is attached."
          : `Internet gateway ${igws.map((g) => g.name || g.id).join(", ")}.`}
      </p>
      <div className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(16rem,1fr))]">
        {columns.map((column) => (
          <section
            key={column.availabilityZone}
            aria-labelledby={`zone-${column.availabilityZone}`}
            className="flex flex-col gap-2"
          >
            <h3 id={`zone-${column.availabilityZone}`} className="text-sm font-medium">
              {column.availabilityZone}
            </h3>
            <ul className="flex flex-col gap-2">
              {column.subnets.map((s) => (
                <li
                  key={s.subnet.id}
                  aria-label={`Subnet ${s.subnet.name || s.subnet.id}`}
                  className="flex flex-col gap-1 rounded-lg border p-2 text-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-medium">
                      {s.subnet.name || s.subnet.id}
                    </span>
                    <Badge
                      variant={s.kind === "public" ? "default" : "secondary"}
                      title={kindHelp[s.kind]}
                    >
                      {kindLabels[s.kind]}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
                    {s.subnet.id}
                    <CopyButton text={s.subnet.id} what="subnet ID" />
                  </div>
                  <div className="font-mono text-xs">{s.subnet.cidr}</div>
                  <div className="text-xs text-muted-foreground">
                    Routes:{" "}
                    <span className="font-mono">
                      {s.routeTable?.name || s.routeTable?.id || "—"}
                    </span>
                    {s.viaMain && " (main)"}
                    {s.hops.length > 0 && (
                      <>
                        {" → "}
                        <span className="font-mono">{s.hops.join(", ")}</span>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
