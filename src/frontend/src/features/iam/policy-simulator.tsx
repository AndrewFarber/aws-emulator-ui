import { PlayIcon } from "lucide-react"
import { useState } from "react"
import { useSimulatePolicy } from "@/api/iam/queries"
import type { RegionParams } from "@/api/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"

/** A decision as people read it, beside IAM's own word for it. */
const decisionLabels: Record<string, string> = {
  allowed: "Allowed",
  explicitDeny: "Denied by a statement",
  implicitDeny: "Denied: nothing allows it",
}

/** The actions typed, split on commas and spaces, without blanks. */
function parseActions(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((action) => action.trim())
    .filter((action) => action !== "")
}

function DecisionBadge({ decision }: { decision: string }) {
  const variant = decision === "allowed" ? "default" : "destructive"
  return (
    <Badge variant={variant}>
      {decisionLabels[decision] ?? decision} ({decision})
    </Badge>
  )
}

/** Asks IAM whether a user or role may do some actions, from the policies it has. */
export function PolicySimulator({
  where,
  principalArn,
}: {
  where: RegionParams
  principalArn: string
}) {
  const [actions, setActions] = useState("s3:GetObject")
  const [resource, setResource] = useState("*")
  const simulate = useSimulatePolicy(where, principalArn)
  const actionNames = parseActions(actions)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    simulate.mutate({ actions: actionNames, resource: resource.trim() || "*" })
  }

  return (
    <section aria-labelledby="simulator-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="simulator-title" className="font-heading font-medium">
          Policy simulator
        </h2>
        <p className="text-sm text-muted-foreground">
          Evaluates this principal's policies; nothing is called for real.
        </p>
      </div>
      <form onSubmit={submit} className="grid max-w-xl gap-3">
        <Field>
          <FieldLabel htmlFor="simulator-actions">Actions</FieldLabel>
          <Input
            id="simulator-actions"
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
            value={actions}
            onValueChange={(value) => setActions(value)}
          />
          <FieldDescription>
            Comma-separated, such as s3:GetObject, sqs:SendMessage.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="simulator-resource">Resource ARN</FieldLabel>
          <Input
            id="simulator-resource"
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
            value={resource}
            onValueChange={(value) => setResource(value)}
          />
          <FieldDescription>* means any resource.</FieldDescription>
        </Field>
        <div>
          <Button
            type="submit"
            variant="outline"
            disabled={actionNames.length === 0 || simulate.isPending}
          >
            <PlayIcon data-icon="inline-start" />
            {simulate.isPending ? "Simulating…" : "Simulate"}
          </Button>
        </div>
        {simulate.isError && <FieldError>{errorMessage(simulate.error)}</FieldError>}
      </form>
      {simulate.isSuccess && (
        <Table aria-label="Simulation results">
          <TableHeader>
            <TableRow>
              <TableHead>Action</TableHead>
              <TableHead>Resource</TableHead>
              <TableHead>Decision</TableHead>
              <TableHead>Matched policies</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {simulate.data.map((r) => (
              <TableRow key={`${r.action} ${r.resource}`}>
                <TableCell className="font-mono text-xs">{r.action}</TableCell>
                <TableCell className="font-mono text-xs break-all">{r.resource}</TableCell>
                <TableCell>
                  <DecisionBadge decision={r.decision} />
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {r.matchedPolicies.length > 0 ? [...new Set(r.matchedPolicies)].join(", ") : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
