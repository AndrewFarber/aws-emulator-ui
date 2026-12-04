import type { StackResourceTypeCoverage } from "@/api/client"
import { Badge } from "@/components/ui/badge"
import { LevelBadge } from "@/features/catalog/level-badge"

/** Whether a status means something went wrong: a failure, or a rollback after one. */
export function isFailedStatus(status: string): boolean {
  return status.endsWith("_FAILED") || status.includes("ROLLBACK")
}

/** A stack, resource or change set status, coloured by how it went. */
export function StackStatusBadge({ status }: { status: string }) {
  if (isFailedStatus(status)) {
    return <Badge variant="destructive">{status}</Badge>
  }
  if (status.endsWith("_IN_PROGRESS")) {
    return <Badge variant="secondary">{status}</Badge>
  }
  return <Badge variant="outline">{status}</Badge>
}

/** The resource type every custom resource counts as (docs/ontology.md, Resource type). */
const customResourceType = "AWS::CloudFormation::CustomResource"

/** The engine's note for a type its catalog doesn't list (catalog/resource_types.go). */
const notRecognised = "The release doesn't recognise it: a template declaring it is refused."

/**
 * The release's coverage of one resource type, or undefined when the engine
 * has no resource-type coverage. A type the catalog doesn't list isn't recognised.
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
  return found ?? { resourceType: name, level: "none", notes: notRecognised }
}

/** A resource type's coverage level; unknown when the release's catalog has none. */
export function ResourceTypeLevel({
  coverage,
}: {
  coverage: StackResourceTypeCoverage | undefined
}) {
  return <LevelBadge level={coverage?.level ?? "unknown"} />
}

/** Whether a stack says it settled successfully: CREATE_COMPLETE, UPDATE_COMPLETE and the like. */
export function claimsSuccess(status: string): boolean {
  return status.endsWith("_COMPLETE") && !isFailedStatus(status) && status !== "DELETE_COMPLETE"
}
