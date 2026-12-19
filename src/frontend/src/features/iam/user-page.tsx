import { useNavigate, useParams } from "@tanstack/react-router"

import type { IamPrincipal } from "@/api/iam/client"
import { useDeleteIamUser, useGroupsForUser, useIamUser } from "@/api/iam/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage, formatDate } from "@/lib/format"
import { AccessKeys } from "./access-keys"
import { AttachedPolicies } from "./attached-policies"
import { cleanups, DeleteWithCleanupButton } from "./delete-with-cleanup-button"
import { DetailsList } from "./details-list"
import { EffectivePermissions } from "./effective-permissions"
import { InlinePolicies } from "./inline-policies"
import { PolicySimulator } from "./policy-simulator"

/** One user: details, access keys, policies, groups, and the policy simulator. */
export function UserPage() {
  const instance = useHealthyInstance()
  const { user } = useParams({ from: "/iam/users/$user" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="user-title">
      <PageBreadcrumb
        crumbs={[{ label: "IAM", onOpen: () => navigate({ to: "/iam/users" }) }, { label: user }]}
      />
      {instance ? (
        <UserView
          instance={instance}
          user={user}
          onDeleted={() => navigate({ to: "/iam/users" })}
        />
      ) : (
        <h1 id="user-title" className="font-heading text-lg font-medium">
          {user}
        </h1>
      )}
    </section>
  )
}

function UserView({
  instance,
  user,
  onDeleted,
}: {
  instance: string
  user: string
  onDeleted: () => void
}) {
  const details = useIamUser(instance, user)
  const remove = useDeleteIamUser(instance)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open user {user}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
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
      <AccessKeys instance={instance} user={u.name} />
      <AttachedPolicies instance={instance} principal={principal} />
      <InlinePolicies instance={instance} principal={principal} />
      <Groups instance={instance} user={u.name} />
      <EffectivePermissions instance={instance} principal={principal} />
      <PolicySimulator instance={instance} principalArn={u.arn} />
    </div>
  )
}

/** The groups a user belongs to; read-only here. */
function Groups({ instance, user }: { instance: string; user: string }) {
  const groups = useGroupsForUser(instance, user)

  let body: React.ReactNode
  if (groups.isPending) {
    body = <Skeleton className="h-8" />
  } else if (groups.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list groups</AlertTitle>
        <AlertDescription>{errorMessage(groups.error)}</AlertDescription>
      </Alert>
    )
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
