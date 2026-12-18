import { useNavigate } from "@tanstack/react-router"
import { DatabaseIcon } from "lucide-react"

import { useDeleteKeyValueStore, useKeyValueStores } from "@/api/cloudfront-functions/queries"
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
import { CreateStoreDialog } from "./create-store-dialog"
import { StoreStatusBadge } from "./labels"

/** Every CloudFront key value store on the instance; create one, open one, or delete one. */
export function KeyValueStoresPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openStore = (store: string) => navigate({ to: "/cloudfront/kvs/$store", params: { store } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="kvs-title">
      <PageBreadcrumb crumbs={[{ label: "KeyValueStore" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="kvs-title" className="font-heading text-lg font-medium">
          Key value stores
        </h1>
        {instance && <CreateStoreDialog instance={instance} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <StoreTable instance={instance} onOpen={openStore} />}
    </section>
  )
}

function StoreTable({ instance, onOpen }: { instance: string; onOpen: (store: string) => void }) {
  const stores = useKeyValueStores(instance)
  const deleteStore = useDeleteKeyValueStore(instance)

  if (stores.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (stores.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list key value stores</AlertTitle>
        <AlertDescription>{errorMessage(stores.error)}</AlertDescription>
      </Alert>
    )
  }
  if (stores.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <DatabaseIcon />
          </EmptyMedia>
          <EmptyTitle>No key value stores yet</EmptyTitle>
          <EmptyDescription>
            Create one, add keys, then associate it with a CloudFront function that reads them.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Comment</TableHead>
          <TableHead>Last modified</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {stores.data.map((store) => (
          <TableRow key={store.arn}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(store.name)}>
                {store.name}
              </Button>
            </TableCell>
            <TableCell>
              <StoreStatusBadge status={store.status} />
            </TableCell>
            <TableCell className="text-muted-foreground">{store.comment || "—"}</TableCell>
            <TableCell className="text-muted-foreground">
              {store.lastModified ? formatDate(store.lastModified) : "—"}
            </TableCell>
            <TableCell>
              <ConfirmDelete
                what={`key value store "${store.name}"`}
                description="Its keys are deleted with it. CloudFront refuses while a function uses it."
                onConfirm={() => deleteStore.mutateAsync(store.name)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
