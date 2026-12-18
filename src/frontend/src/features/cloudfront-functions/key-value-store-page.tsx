import { useNavigate, useParams } from "@tanstack/react-router"
import { KeyRoundIcon, Trash2Icon } from "lucide-react"

import type { KvsStore } from "@/api/cloudfront-functions/client"
import {
  useDeleteKeyValueStore,
  useDeleteKvsKey,
  useKeyValueStore,
  useKeyValueStoreContents,
  useKvsKeys,
} from "@/api/cloudfront-functions/queries"
import { ConfirmButton } from "@/components/confirm-button"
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
import { errorMessage, formatDate, formatFileSize } from "@/lib/format"
import { BulkEditDialog } from "./bulk-edit-dialog"
import { KeyDialog } from "./key-dialog"
import { StoreStatusBadge } from "./labels"

/** One key value store: its details and its keys; add, edit and delete keys. */
export function KeyValueStorePage() {
  const instance = useHealthyInstance()
  const { store } = useParams({ from: "/cloudfront/kvs/$store" })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/cloudfront/kvs" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="kvs-store-title">
      <PageBreadcrumb crumbs={[{ label: "KeyValueStore", onOpen: openList }, { label: store }]} />
      {instance ? (
        <StoreView instance={instance} name={store} onDeleted={openList} />
      ) : (
        <h1 id="kvs-store-title" className="font-heading text-lg font-medium">
          {store}
        </h1>
      )}
    </section>
  )
}

function StoreView({
  instance,
  name,
  onDeleted,
}: {
  instance: string
  name: string
  onDeleted: () => void
}) {
  const details = useKeyValueStore(instance, name)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open key value store {name}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const store = details.data
  const ready = store.status === "READY"

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="kvs-store-title" className="font-heading text-lg font-medium">
              {store.name}
            </h1>
            <StoreStatusBadge status={store.status} />
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{store.arn}</p>
        </div>
        <DeleteStoreButton instance={instance} name={store.name} onDeleted={onDeleted} />
      </div>
      <Details instance={instance} store={store} ready={ready} />
      {ready ? (
        <Keys instance={instance} arn={store.arn} />
      ) : (
        <p className="text-sm text-muted-foreground">
          The store is {store.status}; its keys can be read and written once it's READY.
        </p>
      )}
    </div>
  )
}

/** The store's control-plane record, with its item count and size from the data plane. */
function Details({
  instance,
  store,
  ready,
}: {
  instance: string
  store: KvsStore
  ready: boolean
}) {
  const contents = useKeyValueStoreContents(instance, store.arn, ready)
  const itemCount = contents.data ? String(contents.data.itemCount) : "—"
  const totalSize = contents.data ? formatFileSize(contents.data.totalSizeInBytes) : "—"
  const rows = [
    { label: "ID", value: store.id },
    { label: "Comment", value: store.comment || "—" },
    { label: "Items", value: itemCount },
    { label: "Total size", value: totalSize },
    { label: "Last modified", value: store.lastModified ? formatDate(store.lastModified) : "—" },
  ]
  if (contents.data?.failureReason) {
    rows.push({ label: "Failure reason", value: contents.data.failureReason })
  }
  return (
    <section aria-labelledby="kvs-details-title" className="flex flex-col gap-3">
      <h2 id="kvs-details-title" className="font-heading font-medium">
        Details
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
      </dl>
      {contents.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't read the store's contents</AlertTitle>
          <AlertDescription>{errorMessage(contents.error)}</AlertDescription>
        </Alert>
      )}
    </section>
  )
}

/** Every key with its value; add, edit, delete, or bulk edit. */
function Keys({ instance, arn }: { instance: string; arn: string }) {
  const keys = useKvsKeys(instance, arn, true)
  const deleteKey = useDeleteKvsKey(instance, arn)

  return (
    <section aria-labelledby="kvs-keys-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="kvs-keys-title" className="font-heading font-medium">
          Keys
        </h2>
        <div className="flex gap-2">
          <BulkEditDialog instance={instance} arn={arn} />
          <KeyDialog instance={instance} arn={arn} />
        </div>
      </div>
      {keys.isPending && <Skeleton className="h-16" />}
      {keys.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't list keys</AlertTitle>
          <AlertDescription>{errorMessage(keys.error)}</AlertDescription>
        </Alert>
      )}
      {keys.data?.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <KeyRoundIcon />
            </EmptyMedia>
            <EmptyTitle>No keys yet</EmptyTitle>
            <EmptyDescription>
              Add one; a function associated with this store reads it with kvs.get().
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {keys.data && keys.data.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Key</TableHead>
              <TableHead>Value</TableHead>
              <TableHead className="w-20">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.data.map((entry) => (
              <TableRow key={entry.key}>
                <TableCell className="font-mono text-xs">{entry.key}</TableCell>
                <TableCell className="max-w-md font-mono text-xs break-all whitespace-pre-wrap">
                  {entry.value}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end">
                    <KeyDialog instance={instance} arn={arn} existing={entry} />
                    <ConfirmDelete
                      what={`key "${entry.key}"`}
                      onConfirm={() => deleteKey.mutateAsync(entry.key)}
                    />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}

/** Deletes the store, then goes back to the list. */
function DeleteStoreButton({
  instance,
  name,
  onDeleted,
}: {
  instance: string
  name: string
  onDeleted: () => void
}) {
  const deleteStore = useDeleteKeyValueStore(instance)
  const what = `key value store "${name}"`
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Delete ${what}?`}
      description="Its keys are deleted with it. CloudFront refuses while a function uses it. This can't be undone."
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes ${what}`}
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={async () => {
        await deleteStore.mutateAsync(name)
        onDeleted()
      }}
    >
      <Trash2Icon data-icon="inline-start" />
      Delete
    </ConfirmButton>
  )
}
