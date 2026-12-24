import { useResourceTypeCoverage } from "@/api/cloudformation/queries"
import type { RegionParams } from "@/api/types"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { coverageOf, ResourceTypeCoverageBadge } from "./labels"
import { templateResourceTypes } from "./template"

/**
 * The resource types a template declares, each with its coverage in the
 * instance's release (created or not), before the stack is created.
 */
export function CoveragePreview({ where, body }: { where: RegionParams; body: string }) {
  const coverage = useResourceTypeCoverage(where)
  const types = templateResourceTypes(body)

  if (types.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No resource types found in the template yet.</p>
    )
  }
  const rows = types.map((type) => ({ type, coverage: coverageOf(type, coverage.data) }))
  const notCreated = rows.filter((row) => row.coverage?.created === false)
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Resource types in this template</h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Resource type</TableHead>
            <TableHead>Coverage</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.type}>
              <TableCell className="font-mono text-xs">{row.type}</TableCell>
              <TableCell>
                <ResourceTypeCoverageBadge coverage={row.coverage} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {coverage.data === null && (
        <p className="text-xs text-muted-foreground">
          This release's catalog doesn't cover resource types, so AWS Emulator UI can't tell which
          it creates.
        </p>
      )}
      <Alert>
        <AlertTitle>A complete stack doesn't prove every stack resource exists</AlertTitle>
        <AlertDescription>
          {notCreated.length > 0
            ? `This release doesn't create ${notCreated.map((r) => r.type).join(", ")}, so expect them to be skipped or refused. `
            : ""}
          The emulator's CloudFormation has been seen skipping stack resources it doesn't create
          while still reporting CREATE_COMPLETE, and failing on custom resources it can't run. Check
          the stack resources in their own services after the stack settles.
        </AlertDescription>
      </Alert>
    </div>
  )
}
