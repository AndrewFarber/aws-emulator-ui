import type { StackResourceTypeCoverage } from "@/api/cloudformation/client"
import { Badge } from "@/components/ui/badge"
import { NotCreatedBadge } from "@/features/catalog/coverage"

/** Whether a status means something went wrong: a failure, or a rollback after one. */
export function isFailedOrRolledBack(status: string): boolean {
  return status.endsWith("_FAILED") || status.includes("ROLLBACK")
}

/** A stack, resource or change set status, coloured by how it went. */
export function StackStatusBadge({ status }: { status: string }) {
  if (isFailedOrRolledBack(status)) {
    return <Badge variant="destructive">{status}</Badge>
  }
  if (status.endsWith("_IN_PROGRESS")) {
    return <Badge variant="secondary">{status}</Badge>
  }
  return <Badge variant="outline">{status}</Badge>
}

/** The resource type every custom resource counts as (docs/ontology.md, Resource type). */
const customResourceType = "AWS::CloudFormation::CustomResource"

/**
 * The release's coverage of one resource type, or undefined when the engine
 * has no resource-type coverage. A type the catalog doesn't list isn't
 * recognised, so nothing creates it either.
 */
export function coverageOf(
  type: string,
  coverage: StackResourceTypeCoverage[] | null | undefined,
): StackResourceTypeCoverage | undefined {
  if (!coverage) {
    return undefined
  }
  const name = type.startsWith("Custom::") ? customResourceType : type
  const found = coverage.find((c) => c.resourceType === name)
  return found ?? { resourceType: name, created: false }
}

/** Marks a resource type the release doesn't create; a dash when there is no catalog. */
export function ResourceTypeCoverageBadge({
  coverage,
}: {
  coverage: StackResourceTypeCoverage | undefined
}) {
  if (!coverage) {
    return <span className="text-muted-foreground">—</span>
  }
  return <NotCreatedBadge created={coverage.created} />
}

/** Whether a stack says it settled successfully: CREATE_COMPLETE, UPDATE_COMPLETE and the like. */
export function claimsSuccess(status: string): boolean {
  return (
    status.endsWith("_COMPLETE") && !isFailedOrRolledBack(status) && status !== "DELETE_COMPLETE"
  )
}
