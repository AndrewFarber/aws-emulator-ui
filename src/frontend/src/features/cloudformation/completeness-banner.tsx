import { TriangleAlertIcon } from "lucide-react"
import type { StackDetails } from "@/api/cloudformation/client"
import {
  useResourceTypeCoverage,
  useStackResources,
  useStackTemplate,
} from "@/api/cloudformation/queries"
import type { RegionParams } from "@/api/types"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { coverageOf } from "./labels"
import { templateResources } from "./template"

/**
 * A reminder that a COMPLETE stack may still lack stack resources: the
 * emulator's CloudFormation has been seen skipping them while reporting success.
 * Lists the template's stack resources the stack doesn't have, and the stack's
 * stack resources whose type the release doesn't create. Only for a stack that
 * claims success (claimsSuccess).
 */
export function CompletenessBanner({ where, stack }: { where: RegionParams; stack: StackDetails }) {
  const template = useStackTemplate(where, stack.name)
  const resources = useStackResources(where, stack.name, stack.status)
  const coverage = useResourceTypeCoverage(where)

  const declared = template.data ? templateResources(template.data.original) : []
  const present = new Set((resources.data ?? []).map((r) => r.logicalId))
  const missing = resources.data ? declared.filter((r) => !present.has(r.logicalId)) : []
  const notCreated = (resources.data ?? []).filter(
    (r) => coverageOf(r.type, coverage.data)?.created === false,
  )

  return (
    <Alert>
      <TriangleAlertIcon />
      <AlertTitle>{stack.status} doesn't prove every stack resource exists</AlertTitle>
      <AlertDescription>
        <p>
          The emulator's CloudFormation has been seen skipping stack resources silently while
          reporting success. Check important stack resources in their own services.
        </p>
        {missing.length > 0 && (
          <p>
            In the template but not in the stack (a stack resource with a false Condition is left
            out on purpose):{" "}
            {missing.map((r) => `${r.logicalId} (${r.type || "no type"})`).join(", ")}.
          </p>
        )}
        {notCreated.length > 0 && (
          <p>
            Listed, but this release doesn't create their type:{" "}
            {notCreated.map((r) => `${r.logicalId} (${r.type})`).join(", ")}.
          </p>
        )}
      </AlertDescription>
    </Alert>
  )
}
