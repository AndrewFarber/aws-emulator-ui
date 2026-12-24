import { PlusIcon } from "lucide-react"
import { useRoles } from "@/api/iam/queries"
import { lambdaBasicRoleName } from "@/api/lambda/client"
import { useCreateLambdaBasicRole } from "@/api/lambda/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { isCaptureForwarder } from "@/features/inbox/inbox-data"
import { errorMessage } from "@/lib/format"

/** The service principal a role's trust policy names when Lambda may assume it. */
const lambdaPrincipal = "lambda.amazonaws.com"

/**
 * Picks the execution role a function runs as, by ARN, from the instance's IAM
 * roles. When no role trusts Lambda, offers to create a basic one that does.
 */
export function RoleField({
  where,
  value,
  onChange,
}: {
  where: RegionParams
  value: string
  onChange: (roleArn: string) => void
}) {
  const roles = useRoles(where)
  const createRole = useCreateLambdaBasicRole(where)

  async function onCreateRole() {
    const arn = await createRole.mutateAsync().catch(() => undefined)
    if (arn) onChange(arn)
  }

  if (roles.isPending) {
    return <Skeleton className="h-8" />
  }
  if (roles.isError) {
    return <FieldError>Couldn't list IAM roles: {errorMessage(roles.error)}</FieldError>
  }

  // The inbox's forwarder role is AWS Emulator UI's own, never a function's to run as.
  const pickable = roles.data.filter((r) => !isCaptureForwarder(r.name))
  const lambdaRoles = pickable.filter((r) => r.trustPolicy.includes(lambdaPrincipal))
  const otherRoles = pickable.filter((r) => !r.trustPolicy.includes(lambdaPrincipal))
  // Roles Lambda may assume first; the others still work on the emulator, which doesn't check.
  const ordered = [...lambdaRoles, ...otherRoles]
  const basicRoleExists = roles.data.some((r) => r.name === lambdaBasicRoleName)

  return (
    <Field>
      <FieldLabel>Execution role</FieldLabel>
      {ordered.length > 0 && (
        <Select
          items={ordered.map((r) => ({ value: r.arn, label: r.name }))}
          value={value}
          onValueChange={(next) => onChange((next as string | null) ?? "")}
        >
          <SelectTrigger aria-label="Execution role" className="w-full">
            <SelectValue placeholder="Pick a role" />
          </SelectTrigger>
          <SelectContent>
            {ordered.map((r) => (
              <SelectItem key={r.arn} value={r.arn} label={r.name}>
                {r.name}
                {!r.trustPolicy.includes(lambdaPrincipal) && (
                  <span className="text-muted-foreground">doesn't trust Lambda</span>
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {lambdaRoles.length === 0 && !basicRoleExists && (
        <div className="flex flex-col items-start gap-2">
          <FieldDescription>
            {pickable.length === 0
              ? "There are no IAM roles yet."
              : "No role lets Lambda assume it yet."}{" "}
            Create {lambdaBasicRoleName}: Lambda may assume it, and it may write logs to CloudWatch
            Logs (AWSLambdaBasicExecutionRole).
          </FieldDescription>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={createRole.isPending}
            onClick={onCreateRole}
          >
            <PlusIcon data-icon="inline-start" />
            {createRole.isPending ? "Creating role…" : "Create basic execution role"}
          </Button>
        </div>
      )}
      {createRole.isError && <FieldError>{errorMessage(createRole.error)}</FieldError>}
      <FieldDescription>
        Without CloudWatch Logs permissions, the function runs but writes no log group.
      </FieldDescription>
    </Field>
  )
}
