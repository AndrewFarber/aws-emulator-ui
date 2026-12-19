import { Link } from "@tanstack/react-router"

import type { IamPrincipal } from "@/api/iam/client"
import { useEffectivePolicies } from "@/api/iam/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"
import { effectiveStatements, sourceLabel } from "./permissions"

/**
 * Every statement that applies to a user or role, from all its policies (and
 * a user's groups'), in one table, each with the policy it comes from. Denies
 * come first: an explicit deny wins over any allow. The instance enforces
 * these, as the probe saw: a user with no policy is refused.
 */
export function EffectivePermissions({
  instance,
  principal,
}: {
  instance: string
  principal: IamPrincipal
}) {
  const policies = useEffectivePolicies(instance, principal)

  let body: React.ReactNode
  if (policies.isPending) {
    body = <Skeleton className="h-16" />
  } else if (policies.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read the policies</AlertTitle>
        <AlertDescription>{errorMessage(policies.error)}</AlertDescription>
      </Alert>
    )
  } else {
    const statements = effectiveStatements(policies.data)
    body =
      statements.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No policy applies, so every call this {principal.type} makes is refused (an implicit
          deny).
        </p>
      ) : (
        <Table aria-label="Effective permissions">
          <TableHeader>
            <TableRow>
              <TableHead>Effect</TableHead>
              <TableHead>Actions</TableHead>
              <TableHead>Resources</TableHead>
              <TableHead>From</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {statements.map((s, i) => (
              <TableRow
                // Statements have no ID of their own; their order is stable for one read.
                // biome-ignore lint/suspicious/noArrayIndexKey: see above
                key={i}
              >
                <TableCell className="align-top">
                  <Badge variant={s.effect === "Deny" ? "destructive" : "secondary"}>
                    {s.effect}
                  </Badge>
                </TableCell>
                <TableCell className="align-top font-mono text-xs break-all">
                  {s.notActions && (
                    <span className="font-sans text-muted-foreground">All but </span>
                  )}
                  {s.actions.join(", ") || "—"}
                  {s.condition && (
                    <div className="mt-1 font-sans text-muted-foreground">
                      When <span className="font-mono">{s.condition}</span>
                    </div>
                  )}
                </TableCell>
                <TableCell className="align-top font-mono text-xs break-all">
                  {s.notResources && (
                    <span className="font-sans text-muted-foreground">All but </span>
                  )}
                  {s.resources.join(", ") || "—"}
                </TableCell>
                <TableCell className="align-top text-xs">
                  {s.source.kind === "managed" ? (
                    <Link
                      to="/iam/policies/$policy"
                      params={{ policy: s.source.policy }}
                      className="font-mono underline-offset-4 hover:underline"
                    >
                      {s.source.policy}
                    </Link>
                  ) : (
                    <span className="font-mono">{s.source.policy}</span>
                  )}
                  {s.sid && <span className="text-muted-foreground"> ({s.sid})</span>}
                  <div className="text-muted-foreground">{sourceLabel(s.source)}</div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )
  }

  return (
    <section aria-labelledby="effective-title" className="flex flex-col gap-3">
      <h2 id="effective-title" className="font-heading font-medium">
        Effective permissions
      </h2>
      <p className="text-sm text-muted-foreground">
        Every statement from this {principal.type}&apos;s policies
        {principal.type === "user" ? " and its groups'" : ""}, denies first. The emulator enforces
        them: a call nothing allows is refused.
      </p>
      {body}
    </section>
  )
}
