import { useNavigate } from "@tanstack/react-router"
import { UserIcon } from "lucide-react"

import { useDeleteIamUser, useIamUsers } from "@/api/iam/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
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
import { CreateUserDialog } from "./create-user-dialog"
import { cleanups, DeleteWithCleanupButton } from "./delete-with-cleanup-button"

/** Every IAM user in the instance. */
export function UsersPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openUser = (user: string) => navigate({ to: "/iam/users/$user", params: { user } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="users-title">
      <PageBreadcrumb crumbs={[{ label: "IAM" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="users-title" className="font-heading text-lg font-medium">
          IAM users
        </h1>
        {instance && <CreateUserDialog instance={instance} onCreated={openUser} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <UserTable instance={instance} onOpen={openUser} />}
    </section>
  )
}

function UserTable({ instance, onOpen }: { instance: string; onOpen: (user: string) => void }) {
  const users = useIamUsers(instance)
  const remove = useDeleteIamUser(instance)

  if (users.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (users.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list users</AlertTitle>
        <AlertDescription>{errorMessage(users.error)}</AlertDescription>
      </Alert>
    )
  }
  if (users.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UserIcon />
          </EmptyMedia>
          <EmptyTitle>No users yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Users">
      <TableHeader>
        <TableRow>
          <TableHead>User</TableHead>
          <TableHead>Path</TableHead>
          <TableHead>ARN</TableHead>
          <TableHead>Created</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.data.map((u) => (
          <TableRow key={u.arn}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(u.name)}>
                {u.name}
              </Button>
            </TableCell>
            <TableCell className="font-mono text-xs">{u.path}</TableCell>
            <TableCell className="font-mono text-xs text-muted-foreground break-all">
              {u.arn}
            </TableCell>
            <TableCell className="text-muted-foreground tabular-nums">
              {u.created ? formatDate(u.created) : "—"}
            </TableCell>
            <TableCell>
              <DeleteWithCleanupButton
                what={`user ${u.name}`}
                {...cleanups.user}
                onConfirm={(removeAccess) => remove.mutateAsync({ user: u.name, removeAccess })}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
