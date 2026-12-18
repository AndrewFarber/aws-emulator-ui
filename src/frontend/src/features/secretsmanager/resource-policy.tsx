import { useResourcePolicy } from "@/api/secretsmanager/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { formatJson } from "./value-draft"

/**
 * The secret's resource policy, read-only and formatted (GetResourcePolicy):
 * what the CDK's grantRead across accounts, or a ResourcePolicy, wrote.
 * Changing it is left to the generic console.
 */
export function ResourcePolicySection({ instance, secret }: { instance: string; secret: string }) {
  const policy = useResourcePolicy(instance, secret)

  let body: React.ReactNode
  if (policy.isPending) {
    body = <Skeleton className="h-16" />
  } else if (policy.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the resource policy</AlertTitle>
        <AlertDescription>{errorMessage(policy.error)}</AlertDescription>
      </Alert>
    )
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
