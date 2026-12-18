import { TriangleAlertIcon } from "lucide-react"

import type { StackDetails } from "@/api/cloudformation/client"
import {
  useResourceTypeCoverage,
  useStackResources,
  useStackTemplate,
} from "@/api/cloudformation/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { coverageOf } from "./labels"
import { templateResources } from "./template"

/**
 * A reminder that a COMPLETE stack may still lack resources: the emulator's
 * CloudFormation has been seen skipping resources while reporting success.
 * Lists the template's resources the stack doesn't have, and the stack's
 * resources whose type the release doesn't create. Only for a stack that
 * claims success (claimsSuccess).
 */
export function CompletenessBanner({ instance, stack }: { instance: string; stack: StackDetails }) {
  const template = useStackTemplate(instance, stack.name)
  const resources = useStackResources(instance, stack.name, stack.status)
  const coverage = useResourceTypeCoverage(instance)

  const declared = template.data ? templateResources(template.data.original) : []
  const present = new Set((resources.data ?? []).map((r) => r.logicalId))
  const missing = resources.data ? declared.filter((r) => !present.has(r.logicalId)) : []
  const notCreated = (resources.data ?? []).filter(
    (r) => coverageOf(r.type, coverage.data)?.created === false,
  )

  return (
    <Alert>
      <TriangleAlertIcon />
      <AlertTitle>{stack.status} doesn't prove every resource exists</AlertTitle>
      <AlertDescription>
        <p>
          The emulator's CloudFormation has been seen skipping resources silently while reporting
          success. Check important resources in their own services.
        </p>
        {missing.length > 0 && (
          <p>
            In the template but not in the stack (a resource with a false Condition is left out on
            purpose): {missing.map((r) => `${r.logicalId} (${r.type || "no type"})`).join(", ")}.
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
