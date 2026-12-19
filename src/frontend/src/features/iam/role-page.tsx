import { useNavigate, useParams } from "@tanstack/react-router"

import type { IamPrincipal } from "@/api/iam/client"
import { useDeleteRole, useIamRole } from "@/api/iam/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage, formatDate } from "@/lib/format"
import { isServiceLinked } from "./arns"
import { AttachedPolicies } from "./attached-policies"
import { cleanups, DeleteWithCleanupButton } from "./delete-with-cleanup-button"
import { DetailsList } from "./details-list"
import { EffectivePermissions } from "./effective-permissions"
import { InlinePolicies } from "./inline-policies"
import { PolicySimulator } from "./policy-simulator"
import { TrustPolicy } from "./trust-policy"

/** One role: details, trust policy, policies, and the policy simulator. */
export function RolePage() {
  const instance = useHealthyInstance()
  const { role } = useParams({ from: "/iam/roles/$role" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="role-title">
      <PageBreadcrumb
        crumbs={[{ label: "IAM", onOpen: () => navigate({ to: "/iam/roles" }) }, { label: role }]}
      />
      {instance ? (
        <RoleView
          instance={instance}
          role={role}
          onDeleted={() => navigate({ to: "/iam/roles" })}
        />
      ) : (
        <h1 id="role-title" className="font-heading text-lg font-medium">
          {role}
        </h1>
      )}
    </section>
  )
}

function RoleView({
  instance,
  role,
  onDeleted,
}: {
  instance: string
  role: string
  onDeleted: () => void
}) {
  const navigate = useNavigate()
  const details = useIamRole(instance, role)
  const remove = useDeleteRole(instance)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open role {role}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const r = details.data
  const principal: IamPrincipal = { type: "role", name: r.name }

  async function onDelete(removeAccess: boolean) {
    await remove.mutateAsync({ role: r.name, removeAccess })
    onDeleted()
  }

  const maxSession = r.maxSessionSeconds ? `${r.maxSessionSeconds / 3600} h` : "—"

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="role-title" className="font-heading text-lg font-medium">
              {r.name}
            </h1>
            {isServiceLinked(r.path) && <Badge variant="outline">Service-linked</Badge>}
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{r.arn}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => navigate({ to: "/sts", search: { role: r.arn } })}
          >
            Assume role
          </Button>
          <DeleteWithCleanupButton
            what={`role ${r.name}`}
            {...cleanups.role}
            size="default"
            onConfirm={onDelete}
          />
        </div>
      </div>
      <DetailsList
        rows={[
          { label: "Role name", value: r.name },
          { label: "Description", value: r.description ?? "—" },
          { label: "Role ID", value: <span className="font-mono text-xs">{r.id}</span> },
          { label: "Path", value: <span className="font-mono text-xs">{r.path}</span> },
          { label: "Max session", value: maxSession },
          { label: "Created", value: r.created ? formatDate(r.created) : "—" },
        ]}
      />
      <TrustPolicy instance={instance} role={r.name} trustPolicy={r.trustPolicy} />
      <EffectivePermissions instance={instance} principal={principal} />
      <AttachedPolicies instance={instance} principal={principal} />
      <InlinePolicies instance={instance} principal={principal} />
      <PolicySimulator instance={instance} principalArn={r.arn} />
    </div>
  )
}
