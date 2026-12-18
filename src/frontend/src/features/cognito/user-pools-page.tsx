import { useNavigate } from "@tanstack/react-router"
import { UsersIcon } from "lucide-react"

import { useDeleteUserPool, useUserPools } from "@/api/cognito/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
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
import { CreateUserPoolDialog } from "./create-user-pool-dialog"

/** Every user pool of the instance, with creating and deleting them. */
export function UserPoolsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openPool = (pool: string) => navigate({ to: "/cognito/$pool", params: { pool } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="user-pools-title">
      <PageBreadcrumb crumbs={[{ label: "Cognito" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="user-pools-title" className="font-heading text-lg font-medium">
          User pools
        </h1>
        {instance && <CreateUserPoolDialog instance={instance} onCreated={openPool} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <UserPoolTable instance={instance} onOpen={openPool} />}
    </section>
  )
}

function UserPoolTable({ instance, onOpen }: { instance: string; onOpen: (pool: string) => void }) {
  const pools = useUserPools(instance)
  const deletePool = useDeleteUserPool(instance)

  if (pools.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (pools.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list user pools</AlertTitle>
        <AlertDescription>{errorMessage(pools.error)}</AlertDescription>
      </Alert>
    )
  }
  if (pools.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UsersIcon />
          </EmptyMedia>
          <EmptyTitle>No user pools yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>ID</TableHead>
          <TableHead>Created</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pools.data.map((pool) => (
          <TableRow key={pool.id}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(pool.id)}>
                {pool.name}
              </Button>
            </TableCell>
            <TableCell className="font-mono text-xs text-muted-foreground">{pool.id}</TableCell>
            <TableCell className="text-muted-foreground">
              {pool.created ? formatDate(pool.created) : "—"}
            </TableCell>
            <TableCell>
              <ConfirmDelete
                what={`user pool "${pool.name}"`}
                description="Its users, groups and app clients are deleted with it. AWS refuses while the pool has a domain."
                onConfirm={() => deletePool.mutateAsync(pool.id)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
