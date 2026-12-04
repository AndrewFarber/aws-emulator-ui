import { useResourceTypeCoverage } from "@/api/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { coverageOf, ResourceTypeLevel } from "./labels"
import { templateResourceTypes } from "./template"

/**
 * The resource types a template declares, each with how well the instance's
 * release supports it, before the stack is created.
 */
export function CoveragePreview({ instance, body }: { instance: string; body: string }) {
  const coverage = useResourceTypeCoverage(instance)
  const types = templateResourceTypes(body)

  if (types.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No resource types found in the template yet.</p>
    )
  }
  const rows = types.map((type) => ({ type, coverage: coverageOf(type, coverage.data) }))
  const notCreated = rows.filter((row) => row.coverage?.level === "none")
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Resource types in this template</h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Resource type</TableHead>
            <TableHead>Coverage</TableHead>
            <TableHead>What the release does</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.type}>
              <TableCell className="font-mono text-xs">{row.type}</TableCell>
              <TableCell>
                <ResourceTypeLevel coverage={row.coverage} />
              </TableCell>
              <TableCell className="text-xs whitespace-normal text-muted-foreground">
                {row.coverage?.notes ?? "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {coverage.data === null && (
        <p className="text-xs text-muted-foreground">
          The engine doesn't report resource-type coverage to the app yet; `slipwork cdk check`
          reports it for a CDK app.
        </p>
      )}
      <Alert>
        <AlertTitle>A complete stack doesn't prove every resource exists</AlertTitle>
        <AlertDescription>
          {notCreated.length > 0
            ? `This release doesn't create ${notCreated.map((r) => r.type).join(", ")}, so expect them to be skipped or refused. `
            : ""}
          The emulator's CloudFormation has been seen skipping resources it doesn't create while
          still reporting CREATE_COMPLETE, and failing on custom resources it can't run. Check the
          resources in their own services after the stack settles.
        </AlertDescription>
      </Alert>
    </div>
  )
}
