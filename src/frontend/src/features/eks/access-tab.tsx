import type { Cluster } from "@/api/eks/map"
import { useAccessEntries } from "@/api/eks/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

/** Who may reach the cluster's API: each access entry, its Kubernetes identity and policies. */
export function AccessTab({ where, cluster }: { where: RegionParams; cluster: Cluster }) {
  const entries = useAccessEntries(where, cluster.name)
  if (entries.isPending) return <Skeleton className="h-24" />
  if (entries.isError) {
    return <CallFailed error={entries.error}>Couldn&apos;t read the access entries</CallFailed>
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">
        Authentication mode {cluster.authenticationMode ?? "CONFIG_MAP"}: access entries
        {cluster.authenticationMode === "CONFIG_MAP" ? " don't apply" : " decide who gets in"}.
      </p>
      <Table aria-label="Access entries">
        <TableHeader>
          <TableRow>
            <TableHead>Principal</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Kubernetes user and groups</TableHead>
            <TableHead>Access policies</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.data.map((e) => (
            <TableRow key={e.principalArn}>
              <TableCell className="font-mono text-xs">
                {e.principalArn.split(":").at(-1)}
              </TableCell>
              <TableCell className="text-sm">{e.type ?? "—"}</TableCell>
              <TableCell className="font-mono text-xs">
                {[e.username, ...e.groups].filter(Boolean).join(", ") || "—"}
              </TableCell>
              <TableCell className="text-sm">
                {e.policies.length === 0
                  ? "—"
                  : e.policies
                      .map((p) => `${p.policyArn.split("/").at(-1)} on ${p.scope}`)
                      .join("; ")}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
