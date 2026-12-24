import { useNavigate, useParams } from "@tanstack/react-router"
import type { IamPrincipal } from "@/api/iam/client"
import { useDeleteIamUser, useGroupsForUser, useIamUser } from "@/api/iam/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Skeleton } from "@/components/ui/skeleton"
import { formatDate } from "@/lib/format"
import { AccessKeys } from "./access-keys"
import { AttachedPolicies } from "./attached-policies"
import { cleanups, DeleteWithCleanupButton } from "./delete-with-cleanup-button"
import { DetailsList } from "./details-list"
import { EffectivePermissions } from "./effective-permissions"
import { InlinePolicies } from "./inline-policies"
import { PolicySimulator } from "./policy-simulator"

/** One user: details, access keys, policies, groups, and the policy simulator. */
export function UserPage() {
  const where = useWhere()
  const { user } = useParams({ from: "/iam/users/$user" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="user-title">
      <PageBreadcrumb
        crumbs={[{ label: "IAM", onOpen: () => navigate({ to: "/iam/users" }) }, { label: user }]}
      />
      <UserView where={where} user={user} onDeleted={() => navigate({ to: "/iam/users" })} />
    </section>
  )
}

function UserView({
  where,
  user,
  onDeleted,
}: {
  where: RegionParams
  user: string
  onDeleted: () => void
}) {
  const details = useIamUser(where, user)
  const remove = useDeleteIamUser(where)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return <CallFailed error={details.error}>Couldn't open user {user}</CallFailed>
  }
  const u = details.data
  const principal: IamPrincipal = { type: "user", name: u.name }

  async function onDelete(removeAccess: boolean) {
    await remove.mutateAsync({ user: u.name, removeAccess })
    onDeleted()
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="user-title" className="font-heading text-lg font-medium">
            {u.name}
          </h1>
          <p className="truncate font-mono text-xs text-muted-foreground">{u.arn}</p>
        </div>
        <DeleteWithCleanupButton
          what={`user ${u.name}`}
          {...cleanups.user}
          size="default"
          onConfirm={onDelete}
        />
      </div>
      <DetailsList
        rows={[
          { label: "User name", value: u.name },
          { label: "User ID", value: <span className="font-mono text-xs">{u.id}</span> },
          { label: "Path", value: <span className="font-mono text-xs">{u.path}</span> },
          { label: "Created", value: u.created ? formatDate(u.created) : "—" },
        ]}
      />
      <AccessKeys where={where} user={u.name} />
      <AttachedPolicies where={where} principal={principal} />
      <InlinePolicies where={where} principal={principal} />
      <Groups where={where} user={u.name} />
      <EffectivePermissions where={where} principal={principal} />
      <PolicySimulator where={where} principalArn={u.arn} />
    </div>
  )
}

/** The groups a user belongs to; read-only here. */
function Groups({ where, user }: { where: RegionParams; user: string }) {
  const groups = useGroupsForUser(where, user)

  let body: React.ReactNode
  if (groups.isPending) {
    body = <Skeleton className="h-8" />
  } else if (groups.isError) {
    body = <CallFailed error={groups.error}>Couldn't list groups</CallFailed>
  } else if (groups.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">In no groups.</p>
  } else {
    body = (
      <ul aria-label="Groups" className="flex flex-col gap-1 text-sm">
        {groups.data.map((group) => (
          <li key={group}>{group}</li>
        ))}
      </ul>
    )
  }

  return (
    <section aria-labelledby="groups-title" className="flex flex-col gap-3">
      <h2 id="groups-title" className="font-heading font-medium">
        Groups
      </h2>
      {body}
    </section>
  )
}
