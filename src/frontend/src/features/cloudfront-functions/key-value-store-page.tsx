import { useNavigate, useParams } from "@tanstack/react-router"
import { FileJsonIcon, KeyRoundIcon, PencilIcon, Trash2Icon } from "lucide-react"
import { useId, useState } from "react"

import type { CfFunctionSummary, KvsKey, KvsStore } from "@/api/cloudfront-functions/client"
import {
  useCfFunctions,
  useDeleteKeyValueStore,
  useDeleteKvsKey,
  useKeyValueStore,
  useKeyValueStoreContents,
  useKvsKeys,
  useUpdateKvsComment,
} from "@/api/cloudfront-functions/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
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
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate, formatFileSize } from "@/lib/format"
import { ImportKeysDialog } from "./import-keys-dialog"
import { KeyDialog } from "./key-dialog"
import { exportKeys, formattedJson, matchesFilter, maxStoreBytes } from "./kvs-data"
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
  const functions = useCfFunctions(instance)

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
  const readers = (functions.data ?? []).filter((fn) => fn.keyValueStoreArns.includes(store.arn))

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
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{store.arn}</p>
            <CopyButton text={store.arn} what="store's ARN" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <EditCommentDialog instance={instance} store={store} />
          <DeleteStoreButton
            instance={instance}
            name={store.name}
            readers={readers}
            onDeleted={onDeleted}
          />
        </div>
      </div>
      <Details instance={instance} store={store} ready={ready} />
      <AssociatedFunctions readers={readers} loading={functions.isPending} />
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
  const created = contents.data?.created
  const rows: { label: string; value: React.ReactNode }[] = [
    {
      label: "ID",
      value: (
        <span className="inline-flex items-center gap-1">
          <span className="font-mono text-xs">{store.id}</span>
          <CopyButton text={store.id} what="store's ID" />
        </span>
      ),
    },
    { label: "Comment", value: store.comment || "—" },
    { label: "Items", value: itemCount },
    {
      label: "Total size",
      value: contents.data ? <SizeMeter bytes={contents.data.totalSizeInBytes} /> : totalSize,
    },
    { label: "Created", value: created ? formatDate(created) : "—" },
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

/** The store's size against AWS's 5 MB quota, which the release doesn't enforce. */
function SizeMeter({ bytes }: { bytes: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      {formatFileSize(bytes)} of {formatFileSize(maxStoreBytes)}
      <meter
        aria-label="Size against AWS's quota"
        min={0}
        max={maxStoreBytes}
        high={maxStoreBytes * 0.9}
        value={bytes}
        className="h-2 w-24"
      />
    </span>
  )
}

/** The functions whose configuration reads this store, each linking to its page. */
function AssociatedFunctions({
  readers,
  loading,
}: {
  readers: CfFunctionSummary[]
  loading: boolean
}) {
  const navigate = useNavigate()
  return (
    <section aria-labelledby="kvs-functions-title" className="flex flex-col gap-2">
      <h2 id="kvs-functions-title" className="font-heading font-medium">
        Associated functions
      </h2>
      {loading && <Skeleton className="h-6" />}
      {!loading && readers.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No function reads this store yet. A cloudfront-js-2.0 function chooses it on its page.
        </p>
      )}
      {readers.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm">
          {readers.map((fn) => (
            <li key={fn.arn} className="flex flex-wrap items-center gap-2">
              <Button
                variant="link"
                className="h-auto px-0"
                onClick={() =>
                  navigate({ to: "/cloudfront/functions/$name", params: { name: fn.name } })
                }
              >
                {fn.name}
              </Button>
              <span className="text-xs text-muted-foreground">
                {fn.runtime} · {fn.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Every key with its value: filter, copy, add, edit, delete, import and export. */
function Keys({ instance, arn }: { instance: string; arn: string }) {
  const keys = useKvsKeys(instance, arn, true)
  const deleteKey = useDeleteKvsKey(instance, arn)
  const [filter, setFilter] = useState("")
  const filterId = useId()
  const all = keys.data ?? []
  const shown = all.filter((entry) => matchesFilter(entry, filter))

  async function onExport() {
    try {
      await navigator.clipboard.writeText(exportKeys(all))
    } catch (err) {
      toast.error("Couldn't copy to the clipboard", { description: errorMessage(err) })
      return
    }
    toast.success(`Copied ${all.length} keys in AWS's import format`)
  }

  return (
    <section aria-labelledby="kvs-keys-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="kvs-keys-title" className="font-heading font-medium">
          Keys
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={all.length === 0} onClick={onExport}>
            <FileJsonIcon data-icon="inline-start" />
            Export
          </Button>
          <ImportKeysDialog instance={instance} arn={arn} current={all} />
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
              Add one, or import many; a function associated with this store reads it with
              kvs.get().
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {all.length > 0 && (
        <>
          <Field className="max-w-sm">
            <FieldLabel htmlFor={filterId} className="sr-only">
              Filter keys
            </FieldLabel>
            <Input
              id={filterId}
              type="search"
              placeholder="Filter keys and values"
              value={filter}
              onValueChange={(next) => setFilter(next)}
            />
          </Field>
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">No key or value contains "{filter}".</p>
          ) : (
            <Table aria-labelledby="kvs-keys-title">
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Value</TableHead>
                  <TableHead className="w-32">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((entry) => (
                  <KeyRow
                    key={entry.key}
                    instance={instance}
                    arn={arn}
                    entry={entry}
                    onDelete={() => deleteKey.mutateAsync(entry.key)}
                  />
                ))}
              </TableBody>
            </Table>
          )}
          {filter.trim() !== "" && shown.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {shown.length} of {all.length} keys.
            </p>
          )}
        </>
      )}
    </section>
  )
}

/** One key: its value (JSON formatted on request), copy buttons, edit and delete. */
function KeyRow({
  instance,
  arn,
  entry,
  onDelete,
}: {
  instance: string
  arn: string
  entry: KvsKey
  onDelete: () => Promise<unknown>
}) {
  const json = formattedJson(entry.value)
  return (
    <TableRow>
      <TableCell className="align-top font-mono text-xs">{entry.key}</TableCell>
      <TableCell className="max-w-md align-top font-mono text-xs">
        {json ? (
          <details>
            <summary className="cursor-pointer truncate">{entry.value}</summary>
            <pre className="mt-2 rounded-md bg-muted/40 p-2 whitespace-pre-wrap">{json}</pre>
          </details>
        ) : (
          <span className="line-clamp-3 break-all whitespace-pre-wrap">{entry.value}</span>
        )}
      </TableCell>
      <TableCell className="align-top">
        <div className="flex justify-end">
          <CopyButton text={entry.key} what={`key "${entry.key}"`} />
          <CopyButton text={entry.value} what={`value of "${entry.key}"`} />
          <KeyDialog instance={instance} arn={arn} existing={entry} />
          <ConfirmDelete what={`key "${entry.key}"`} onConfirm={onDelete} />
        </div>
      </TableCell>
    </TableRow>
  )
}

/** Changes the store's comment (UpdateKeyValueStore). */
function EditCommentDialog({ instance, store }: { instance: string; store: KvsStore }) {
  const commentId = useId()
  const [open, setOpen] = useState(false)
  const [comment, setComment] = useState("")
  const update = useUpdateKvsComment(instance, store.name)

  function onOpenChange(next: boolean) {
    if (!next && update.isPending) return
    setOpen(next)
    if (next) setComment(store.comment)
    else update.reset()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await update.mutateAsync(comment.trim())
    } catch {
      return // shown under the form
    }
    toast.success(`Saved the comment of "${store.name}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <PencilIcon data-icon="inline-start" />
        Edit comment
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit the comment of "{store.name}"</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={commentId}>Comment</FieldLabel>
            <Input
              id={commentId}
              autoFocus
              autoComplete="off"
              value={comment}
              onValueChange={(next) => setComment(next)}
            />
          </Field>
          {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Deletes the store, then goes back to the list; names the functions still reading it. */
function DeleteStoreButton({
  instance,
  name,
  readers,
  onDeleted,
}: {
  instance: string
  name: string
  readers: CfFunctionSummary[]
  onDeleted: () => void
}) {
  const deleteStore = useDeleteKeyValueStore(instance)
  const what = `key value store "${name}"`
  const inUse =
    readers.length > 0
      ? ` CloudFront refuses while a function reads it: remove it from ${readers.map((fn) => fn.name).join(", ")} first.`
      : ""
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Delete ${what}?`}
      description={`Its keys are deleted with it. This can't be undone.${inUse}`}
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
