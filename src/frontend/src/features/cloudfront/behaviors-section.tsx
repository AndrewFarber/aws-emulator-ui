import type { DistributionCacheBehavior, DistributionDetails } from "@/api/cloudfront/client"
import { useDistributionCachePolicies } from "@/api/cloudfront/queries"
import type { RegionParams } from "@/api/types"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { arnName } from "@/lib/arn"
import { FunctionsDialog } from "./functions-dialog"

/** The functions a behavior runs, one "event: name" per line; "None" when it runs none. */
function functionsSummary(behavior: DistributionCacheBehavior): string {
  const lines = behavior.functions.map((f) => `${f.event}: ${arnName(f.functionArn)}`)
  return lines.join("\n") || "None"
}

/**
 * A distribution's cache behaviors, the default one first. They're read-only
 * here, except for the functions the default behavior runs.
 */
export function BehaviorsSection({
  where,
  distribution,
}: {
  where: RegionParams
  distribution: DistributionDetails
}) {
  const policies = useDistributionCachePolicies(where)

  /** A cache policy's name, else its ID until the names load. */
  function policyName(id: string | undefined): string {
    if (!id) {
      return "None (legacy cache settings)"
    }
    const policy = policies.data?.find((p) => p.id === id)
    return policy?.name ?? id
  }

  return (
    <section aria-labelledby="behaviors-title" className="flex flex-col gap-3">
      <h2 id="behaviors-title" className="font-heading font-medium">
        Cache behaviors
      </h2>
      <p className="text-sm text-muted-foreground">
        A request takes the first behavior whose path pattern matches it, else the default one.
      </p>
      <Table aria-label="Cache behaviors">
        <TableHeader>
          <TableRow>
            <TableHead>Path pattern</TableHead>
            <TableHead>Origin</TableHead>
            <TableHead>Viewer protocol</TableHead>
            <TableHead>Cache policy</TableHead>
            <TableHead>Methods</TableHead>
            <TableHead>Functions</TableHead>
            <TableHead className="w-32">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {distribution.behaviors.map((behavior) => (
            <TableRow key={behavior.pathPattern ?? "default"}>
              <TableCell className="font-mono text-xs">
                {behavior.pathPattern ?? "Default (*)"}
              </TableCell>
              <TableCell className="font-mono text-xs">{behavior.targetOriginId}</TableCell>
              <TableCell className="font-mono text-xs">{behavior.viewerProtocolPolicy}</TableCell>
              <TableCell className="text-xs break-all">
                {policyName(behavior.cachePolicyId)}
              </TableCell>
              <TableCell className="font-mono text-xs">
                {behavior.allowedMethods.join(", ") || "—"}
              </TableCell>
              <TableCell className="font-mono text-xs whitespace-pre-line">
                {functionsSummary(behavior)}
              </TableCell>
              <TableCell>
                {behavior.pathPattern === undefined && (
                  <FunctionsDialog
                    where={where}
                    distributionId={distribution.id}
                    current={behavior.functions}
                  />
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
