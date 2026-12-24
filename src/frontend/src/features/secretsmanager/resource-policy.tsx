import { useResourcePolicy } from "@/api/secretsmanager/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { Skeleton } from "@/components/ui/skeleton"
import { formatJson } from "./value-draft"

/**
 * The secret's resource policy, read-only and formatted (GetResourcePolicy):
 * what the CDK's grantRead across accounts, or a ResourcePolicy, wrote.
 * Changing it is left to the generic console.
 */
export function ResourcePolicySection({ where, secret }: { where: RegionParams; secret: string }) {
  const policy = useResourcePolicy(where, secret)

  let body: React.ReactNode
  if (policy.isPending) {
    body = <Skeleton className="h-16" />
  } else if (policy.isError) {
    body = <CallFailed error={policy.error}>Couldn't read the resource policy</CallFailed>
  } else if (policy.data === undefined) {
    body = <p className="text-sm text-muted-foreground">No resource policy.</p>
  } else {
    body = (
      <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
        {formatJson(policy.data) ?? policy.data}
      </pre>
    )
  }

  return (
    <section aria-labelledby="policy-title" className="flex flex-col gap-3">
      <h2 id="policy-title" className="font-heading font-medium">
        Resource policy
      </h2>
      {body}
    </section>
  )
}
