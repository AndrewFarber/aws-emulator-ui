import { ScanSearchIcon } from "lucide-react"
import type { StackDetails } from "@/api/cloudformation/client"
import { useDetectStackDrift, useStackResourceDrifts } from "@/api/cloudformation/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

/** A drift status: IN_SYNC, MODIFIED, DELETED, DRIFTED or NOT_CHECKED. */
function DriftBadge({ status }: { status: string }) {
  if (status === "IN_SYNC") {
    return <Badge variant="outline">{status}</Badge>
  }
  if (status === "NOT_CHECKED" || status === "UNKNOWN") {
    return <Badge variant="secondary">{status}</Badge>
  }
  return <Badge variant="destructive">{status}</Badge>
}

/**
 * Whether a stack's stack resources still match its template: detect drift,
 * then see each checked stack resource's differences.
 */
export function StackDrift({
  where,
  stack,
  settling,
}: {
  where: RegionParams
  stack: StackDetails
  /** While the stack is changing, drift can't be detected. */
  settling: boolean
}) {
  const detect = useDetectStackDrift(where, stack.name)
  const drifts = useStackResourceDrifts(where, stack.name)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm">
          <span>Stack drift:</span>
          <DriftBadge status={stack.driftStatus} />
        </div>
        <Button
          variant="outline"
          disabled={settling || detect.isPending}
          onClick={() => detect.mutate()}
        >
          <ScanSearchIcon data-icon="inline-start" />
          {detect.isPending ? "Detecting…" : "Detect drift"}
        </Button>
      </div>
      {detect.isError && <CallFailed error={detect.error}>Couldn't detect drift</CallFailed>}
      {detect.data?.status === "DETECTION_FAILED" && (
        <Alert variant="destructive">
          <AlertTitle>Drift detection failed</AlertTitle>
          <AlertDescription>{detect.data.reason ?? "No reason given."}</AlertDescription>
        </Alert>
      )}
      {drifts.isPending && <Skeleton className="h-16" />}
      {drifts.isError && <CallFailed error={drifts.error}>Couldn't read drift results</CallFailed>}
      {drifts.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No drift results yet. Detect drift to compare each stack resource with the template.
        </p>
      )}
      {drifts.data && drifts.data.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Logical ID</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Drift</TableHead>
              <TableHead>Differences</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {drifts.data.map((d) => (
              <TableRow key={d.logicalId}>
                <TableCell>{d.logicalId}</TableCell>
                <TableCell className="font-mono text-xs">{d.type}</TableCell>
                <TableCell>
                  <DriftBadge status={d.status} />
                </TableCell>
                <TableCell className="text-xs whitespace-normal">
                  {d.differences.length === 0
                    ? "—"
                    : d.differences.map((p) => (
                        <div key={p.path} className="font-mono">
                          {p.path}: {p.expected || "(none)"} → {p.actual || "(none)"}
                        </div>
                      ))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
