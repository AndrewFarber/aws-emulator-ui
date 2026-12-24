import type { Cluster } from "@/api/eks/map"
import { useInsights, useNodegroups, useUpdates } from "@/api/eks/queries"
import type { RegionParams } from "@/api/types"
import { Badge } from "@/components/ui/badge"
import { FieldError } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage, formatDate } from "@/lib/format"

/** What EKS flags about the cluster, then every update to it and its node groups, newest first. */
export function UpdatesTab({ where, cluster }: { where: RegionParams; cluster: Cluster }) {
  const nodegroups = useNodegroups(where, cluster.name)
  const updates = useUpdates(
    where,
    cluster.name,
    nodegroups.data?.map((n) => n.name),
  )
  const insights = useInsights(where, cluster.name)
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="insights-title" className="flex flex-col gap-2">
        <h2 id="insights-title" className="font-medium">
          Insights
        </h2>
        {insights.isPending && <Skeleton className="h-12" />}
        {insights.isError && <FieldError>{errorMessage(insights.error)}</FieldError>}
        <ul className="flex flex-col gap-1 text-sm">
          {insights.data?.map((i) => (
            <li key={i.name} className="flex flex-wrap items-baseline gap-2">
              <Badge
                variant={
                  i.status === "PASSING"
                    ? "secondary"
                    : i.status === "ERROR"
                      ? "destructive"
                      : "outline"
                }
              >
                {i.status}
              </Badge>
              <span className="font-medium">{i.name}</span>
              {i.reason && <span className="text-muted-foreground">{i.reason}</span>}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="updates-title" className="flex flex-col gap-2">
        <h2 id="updates-title" className="font-medium">
          Updates
        </h2>
        {updates.isPending && <Skeleton className="h-16" />}
        {updates.isError && <FieldError>{errorMessage(updates.error)}</FieldError>}
        {updates.data?.length === 0 && <p className="text-sm text-muted-foreground">None yet.</p>}
        {updates.data && updates.data.length > 0 && (
          <Table aria-label="Updates">
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead>Of</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Changes</TableHead>
                <TableHead>Started</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {updates.data.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="text-sm">{u.type}</TableCell>
                  <TableCell className="text-sm">
                    {u.nodegroup ? `node group ${u.nodegroup}` : "the cluster"}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        u.status === "Successful"
                          ? "secondary"
                          : u.status === "Failed"
                            ? "destructive"
                            : "outline"
                      }
                    >
                      {u.status}
                    </Badge>
                    {u.errors.map((e) => (
                      <p key={e} className="text-xs text-destructive">
                        {e}
                      </p>
                    ))}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {u.params.map((p) => `${p.type} ${p.value}`).join(", ")}
                  </TableCell>
                  <TableCell className="text-sm">
                    {u.created ? formatDate(u.created) : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  )
}
