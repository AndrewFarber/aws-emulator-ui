import { useNavigate, useParams } from "@tanstack/react-router"

import type { IamPolicy } from "@/api/iam/client"
import { useDeleteIamPolicy, useIamPolicy, usePolicyEntities } from "@/api/iam/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage, formatDate } from "@/lib/format"
import { cleanups, DeleteWithCleanupButton } from "./delete-with-cleanup-button"
import { DetailsList } from "./details-list"
import { PolicyVersions, VersionDocument } from "./policy-versions"

/** One managed policy: details, its default document, versions, and who it's attached to. */
export function PolicyPage() {
  const instance = useHealthyInstance()
  const { policy } = useParams({ from: "/iam/policies/$policy" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="policy-title">
      <PageBreadcrumb
        crumbs={[
          { label: "IAM", onOpen: () => navigate({ to: "/iam/policies" }) },
          { label: policy },
        ]}
      />
      {instance ? (
        <PolicyView
          instance={instance}
          name={policy}
          onDeleted={() => navigate({ to: "/iam/policies" })}
        />
      ) : (
        <h1 id="policy-title" className="font-heading text-lg font-medium">
          {policy}
        </h1>
      )}
    </section>
  )
}

function PolicyView({
  instance,
  name,
  onDeleted,
}: {
  instance: string
  name: string
  onDeleted: () => void
}) {
  const details = useIamPolicy(instance, name)
  const remove = useDeleteIamPolicy(instance)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open policy {name}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const p = details.data

  async function onDelete(removeAll: boolean) {
    await remove.mutateAsync({ arn: p.arn, removeAll })
    onDeleted()
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="policy-title" className="font-heading text-lg font-medium">
              {p.name}
            </h1>
            {p.awsManaged && <Badge variant="outline">AWS managed</Badge>}
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{p.arn}</p>
        </div>
        {/* AWS's own policies can't be deleted. */}
        {!p.awsManaged && (
          <DeleteWithCleanupButton
            what={`policy ${p.name}`}
            {...cleanups.policy}
            size="default"
            onConfirm={onDelete}
          />
        )}
      </div>
      <DetailsList
        rows={[
          { label: "Policy name", value: p.name },
          { label: "Description", value: p.description ?? "—" },
          { label: "Policy ID", value: <span className="font-mono text-xs">{p.id}</span> },
          { label: "Path", value: <span className="font-mono text-xs">{p.path}</span> },
          { label: "Default version", value: p.defaultVersion },
          { label: "Attachments", value: p.attachmentCount },
          { label: "Managed by", value: p.awsManaged ? "AWS" : "You (customer managed)" },
          { label: "Created", value: p.created ? formatDate(p.created) : "—" },
          { label: "Updated", value: p.updated ? formatDate(p.updated) : "—" },
        ]}
      />
      <section aria-labelledby="document-title" className="flex flex-col gap-3">
        <h2 id="document-title" className="font-heading font-medium">
          Policy document ({p.defaultVersion}, the default)
        </h2>
        <VersionDocument instance={instance} arn={p.arn} version={p.defaultVersion} />
      </section>
      <PolicyVersions instance={instance} policy={p} />
      <AttachedEntities instance={instance} policy={p} />
    </div>
  )
}

/** The users, roles and groups a policy is attached to; users and roles open. */
function AttachedEntities({ instance, policy }: { instance: string; policy: IamPolicy }) {
  const entities = usePolicyEntities(instance, policy.arn)
  const navigate = useNavigate()

  let body: React.ReactNode
  if (entities.isPending) {
    body = <Skeleton className="h-16" />
  } else if (entities.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list who it's attached to</AlertTitle>
        <AlertDescription>{errorMessage(entities.error)}</AlertDescription>
      </Alert>
    )
  } else {
    const { users, roles, groups } = entities.data
    if (users.length + roles.length + groups.length === 0) {
      body = <p className="text-sm text-muted-foreground">Not attached to anything.</p>
    } else {
      body = (
        <Table aria-label="Attached to">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Type</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => (
              <TableRow key={`user ${user}`}>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto px-0"
                    onClick={() => navigate({ to: "/iam/users/$user", params: { user } })}
                  >
                    {user}
                  </Button>
                </TableCell>
                <TableCell className="text-muted-foreground">User</TableCell>
              </TableRow>
            ))}
            {roles.map((role) => (
              <TableRow key={`role ${role}`}>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto px-0"
                    onClick={() => navigate({ to: "/iam/roles/$role", params: { role } })}
                  >
                    {role}
                  </Button>
                </TableCell>
                <TableCell className="text-muted-foreground">Role</TableCell>
              </TableRow>
            ))}
            {groups.map((group) => (
              <TableRow key={`group ${group}`}>
                <TableCell>{group}</TableCell>
                <TableCell className="text-muted-foreground">Group</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )
    }
  }

  return (
    <section aria-labelledby="entities-title" className="flex flex-col gap-3">
      <h2 id="entities-title" className="font-heading font-medium">
        Attached to
      </h2>
      {body}
    </section>
  )
}
