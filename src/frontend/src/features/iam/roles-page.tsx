import { useNavigate } from "@tanstack/react-router"
import { ShieldIcon } from "lucide-react"
import { useState } from "react"

import { useDeleteRole, useRoles } from "@/api/iam/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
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
import { isServiceLinked, nameMatches } from "./arns"
import { CreateRoleDialog } from "./create-role-dialog"
import { cleanups, DeleteWithCleanupButton } from "./delete-with-cleanup-button"

/** Every IAM role in the instance. */
export function RolesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openRole = (role: string) => navigate({ to: "/iam/roles/$role", params: { role } })
  const [filter, setFilter] = useState("")

  return (
    <section className="flex flex-col gap-4" aria-labelledby="roles-title">
      <PageBreadcrumb crumbs={[{ label: "IAM" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="roles-title" className="font-heading text-lg font-medium">
          IAM roles
        </h1>
        {instance && <CreateRoleDialog instance={instance} onCreated={openRole} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      <Input
        aria-label="Filter roles"
        type="search"
        className="max-w-xs"
        placeholder="Filter by name"
        value={filter}
        onValueChange={(next) => setFilter(next)}
      />
      {instance && <RoleTable instance={instance} filter={filter} onOpen={openRole} />}
    </section>
  )
}

function RoleTable({
  instance,
  filter,
  onOpen,
}: {
  instance: string
  filter: string
  onOpen: (role: string) => void
}) {
  const roles = useRoles(instance)
  const remove = useDeleteRole(instance)

  if (roles.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (roles.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list roles</AlertTitle>
        <AlertDescription>{errorMessage(roles.error)}</AlertDescription>
      </Alert>
    )
  }
  if (roles.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ShieldIcon />
          </EmptyMedia>
          <EmptyTitle>No roles yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const shown = roles.data.filter((r) => nameMatches(r.name, filter))
  if (shown.length === 0) {
    return <p className="text-sm text-muted-foreground">No role&apos;s name contains “{filter}”.</p>
  }
  return (
    <Table aria-label="Roles">
      <TableHeader>
        <TableRow>
          <TableHead>Role</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Path</TableHead>
          <TableHead>Created</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {shown.map((r) => (
          <TableRow key={r.arn}>
            <TableCell>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="link" className="h-auto px-0" onClick={() => onOpen(r.name)}>
                  {r.name}
                </Button>
                {isServiceLinked(r.path) && <Badge variant="outline">Service-linked</Badge>}
              </div>
            </TableCell>
            <TableCell className="whitespace-normal text-muted-foreground">
              {r.description ?? "—"}
            </TableCell>
            <TableCell className="font-mono text-xs break-all">{r.path}</TableCell>
            <TableCell className="text-muted-foreground tabular-nums">
              {r.created ? formatDate(r.created) : "—"}
            </TableCell>
            <TableCell>
              <DeleteWithCleanupButton
                what={`role ${r.name}`}
                {...cleanups.role}
                onConfirm={(removeAccess) => remove.mutateAsync({ role: r.name, removeAccess })}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
