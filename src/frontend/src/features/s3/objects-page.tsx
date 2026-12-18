import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import {
  DownloadIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  SettingsIcon,
  Trash2Icon,
} from "lucide-react"
import { useState } from "react"

import { type ObjectRef, s3 } from "@/api/s3/client"
import { useDeleteKeys, useDeleteObject, useObjects, useVersions } from "@/api/s3/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { type Crumb, PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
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
import { NewFolderDialog, NewObjectDialog } from "./new-object-dialog"
import { ObjectPanel } from "./object-panel"
import { baseName, prefixSteps } from "./paths"
import { UploadDialog } from "./upload-dialog"

export function ObjectsPage() {
  const instance = useHealthyInstance()
  const { bucket } = useParams({ from: "/s3/$bucket" })
  const prefix = useSearch({ from: "/s3/$bucket", select: (s) => s.prefix ?? "" })
  if (!instance) {
    // The alert above the page says why there is nothing to show.
    return (
      <h1 className="truncate font-heading text-lg font-medium">
        s3://{bucket}/{prefix}
      </h1>
    )
  }
  return <ObjectsView instance={instance} />
}

function ObjectsView({ instance }: { instance: string }) {
  const { bucket } = useParams({ from: "/s3/$bucket" })
  const search = useSearch({ from: "/s3/$bucket" })
  const prefix = search.prefix ?? ""
  const navigate = useNavigate({ from: "/s3/$bucket" })
  // Another folder of this bucket ("" is its root); the panel closes.
  const openPrefix = (p: string) =>
    navigate({ search: { ...(p ? { prefix: p } : {}), versions: search.versions } })
  // The object (or version) in the panel, or none.
  const openObject = (object?: ObjectRef) =>
    navigate({
      search: (s) => ({
        prefix: s.prefix,
        versions: s.versions,
        key: object?.key,
        version: object?.versionId,
      }),
    })
  const shown: ObjectRef | undefined = search.key
    ? { bucket, key: search.key, versionId: search.version }
    : undefined

  const steps = prefixSteps(prefix)
  // S3 › bucket › each folder down to this one. The last step is this page,
  // so it opens nothing.
  const atRoot = steps.length === 0
  const crumbs: Crumb[] = [
    { label: "S3", onOpen: () => navigate({ to: "/s3" }) },
    { label: bucket, onOpen: atRoot ? undefined : () => openPrefix("") },
    ...steps.map((step, i) => ({
      label: step.label,
      onOpen: i === steps.length - 1 ? undefined : () => openPrefix(step.prefix),
    })),
  ]

  return (
    <section className="flex flex-col gap-4" aria-labelledby="objects-title">
      <PageBreadcrumb crumbs={crumbs} />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="objects-title" className="truncate font-heading text-lg font-medium">
          s3://{bucket}/{prefix}
        </h1>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => navigate({ to: "/s3/$bucket/settings", params: { bucket } })}
          >
            <SettingsIcon data-icon="inline-start" />
            Settings
          </Button>
          <NewFolderDialog
            instance={instance}
            bucket={bucket}
            prefix={prefix}
            onCreated={openPrefix}
          />
          <NewObjectDialog
            instance={instance}
            bucket={bucket}
            prefix={prefix}
            onCreated={(key) => openObject({ bucket, key })}
          />
          <UploadDialog instance={instance} bucket={bucket} prefix={prefix} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <JumpToPrefix key={prefix} prefix={prefix} onJump={openPrefix} />
        <div className="flex items-center gap-2">
          <Switch
            id="show-versions"
            checked={search.versions === true}
            onCheckedChange={(checked) =>
              navigate({ search: (s) => ({ ...s, versions: checked ? true : undefined }) })
            }
          />
          <Label htmlFor="show-versions">Show versions</Label>
        </div>
      </div>

      <div
        className={
          shown ? "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_30rem]" : "flex flex-col"
        }
      >
        {search.versions ? (
          <VersionList
            instance={instance}
            bucket={bucket}
            prefix={prefix}
            shown={shown}
            onOpenPrefix={openPrefix}
            onOpenObject={openObject}
          />
        ) : (
          // Keyed by the prefix, so a selection never outlives its folder.
          <ObjectList
            key={prefix}
            instance={instance}
            bucket={bucket}
            prefix={prefix}
            shown={shown}
            onOpenPrefix={openPrefix}
            onOpenObject={openObject}
          />
        )}
        {shown && (
          <ObjectPanel
            instance={instance}
            object={shown}
            onOpen={(object) => openObject(object)}
            onClose={() => openObject(undefined)}
          />
        )}
      </div>
    </section>
  )
}

/** Opens a typed prefix: "logs/2026" opens the folder logs/2026/. */
function JumpToPrefix({ prefix, onJump }: { prefix: string; onJump: (prefix: string) => void }) {
  const [text, setText] = useState(prefix)
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const trimmed = text.trim().replace(/^\/+/, "")
        onJump(trimmed === "" || trimmed.endsWith("/") ? trimmed : `${trimmed}/`)
      }}
    >
      <Input
        aria-label="Prefix"
        placeholder="Go to a prefix: logs/2026/"
        className="w-72 font-mono text-xs"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Button type="submit" variant="outline" size="sm">
        Go
      </Button>
    </form>
  )
}

type ListProps = {
  instance: string
  bucket: string
  prefix: string
  shown?: ObjectRef
  onOpenPrefix: (prefix: string) => void
  /** Opens an object (or a version) in the panel; undefined closes it. */
  onOpenObject: (object: ObjectRef | undefined) => void
}

/** The folders and objects under the prefix, to open, pick and delete. */
function ObjectList({ instance, bucket, prefix, shown, onOpenPrefix, onOpenObject }: ListProps) {
  const objects = useObjects(instance, bucket, prefix)
  const deleteObject = useDeleteObject(instance, bucket)
  const deleteKeys = useDeleteKeys(instance, bucket)
  // Picked folders (keys ending in "/") and objects.
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const pages = objects.data?.pages ?? []
  const prefixes = pages.flatMap((p) => p.prefixes)
  // An object whose key is the prefix itself is a "folder" placeholder (the
  // AWS console makes them); it has no name to show here.
  const items = pages.flatMap((p) => p.objects).filter((o) => o.key !== prefix)
  const all = [...prefixes, ...items.map((o) => o.key)]

  const toggle = (key: string, on: boolean) => {
    const next = new Set(picked)
    if (on) next.add(key)
    else next.delete(key)
    setPicked(next)
  }

  /** Deletes the picked objects, and every object under each picked folder. */
  async function deletePicked() {
    const chosen = [...picked]
    const folders = chosen.filter((key) => key.endsWith("/"))
    const under = await Promise.all(folders.map((f) => s3.allKeys(instance, bucket, f)))
    const keys = [
      ...chosen.filter((key) => !key.endsWith("/")).map((key) => ({ key })),
      ...under.flat(),
    ]
    const count = await deleteKeys.mutateAsync(keys)
    setPicked(new Set())
    if (shown && keys.some((k) => k.key === shown.key)) onOpenObject(undefined)
    return count
  }

  if (objects.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (objects.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>
          Couldn't list s3://{bucket}/{prefix}
        </AlertTitle>
        <AlertDescription>{errorMessage(objects.error)}</AlertDescription>
      </Alert>
    )
  }
  if (all.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderOpenIcon />
          </EmptyMedia>
          <EmptyTitle>{prefix ? "Nothing under this prefix" : "This bucket is empty"}</EmptyTitle>
          <EmptyDescription>Upload files or create an object to add one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-8 items-center gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Refresh"
          disabled={objects.isFetching}
          onClick={() => objects.refetch()}
        >
          <RefreshCwIcon className={objects.isFetching ? "animate-spin" : undefined} />
        </Button>
        {picked.size > 0 && (
          <ConfirmButton
            trigger={<Button variant="destructive" size="sm" />}
            title={`Delete ${picked.size} picked?`}
            description="Every picked object, and every object under each picked folder. In a versioned bucket, each gets a delete marker and keeps its versions."
            confirmLabel="Delete"
            agentConfirm={`Deletes ${picked.size} objects or folders from s3://${bucket}`}
            done="Deleted the picked objects"
            failed="Couldn't delete them all"
            onConfirm={deletePicked}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete {picked.size} picked
          </ConfirmButton>
        )}
      </div>
      <Table aria-label="Objects">
        <TableHeader>
          <TableRow>
            <TableHead className="w-8">
              <Checkbox
                aria-label="Pick all"
                checked={
                  picked.size === 0 ? false : picked.size === all.length ? true : "indeterminate"
                }
                onCheckedChange={(on) => setPicked(new Set(on === true ? all : []))}
              />
            </TableHead>
            <TableHead>Name</TableHead>
            <TableHead className="text-right">Size</TableHead>
            <TableHead>Modified</TableHead>
            <TableHead className="w-24">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {prefixes.map((p) => (
            <TableRow key={p}>
              <TableCell>
                <Checkbox
                  aria-label={`Pick ${p}`}
                  checked={picked.has(p)}
                  onCheckedChange={(on) => toggle(p, on === true)}
                />
              </TableCell>
              <TableCell>
                <Button variant="link" className="h-auto px-0" onClick={() => onOpenPrefix(p)}>
                  <FolderIcon data-icon="inline-start" />
                  {baseName(p, prefix)}
                </Button>
              </TableCell>
              <TableCell />
              <TableCell />
              <TableCell />
            </TableRow>
          ))}
          {items.map((o) => (
            <TableRow key={o.key} data-state={shown?.key === o.key ? "selected" : undefined}>
              <TableCell>
                <Checkbox
                  aria-label={`Pick ${o.key}`}
                  checked={picked.has(o.key)}
                  onCheckedChange={(on) => toggle(o.key, on === true)}
                />
              </TableCell>
              <TableCell>
                <Button
                  variant="link"
                  className="h-auto px-0 text-foreground"
                  onClick={() => onOpenObject({ bucket, key: o.key })}
                >
                  <FileIcon data-icon="inline-start" className="text-muted-foreground" />
                  {baseName(o.key, prefix)}
                </Button>
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatFileSize(o.size)}</TableCell>
              <TableCell className="text-muted-foreground">{formatDate(o.modified)}</TableCell>
              <TableCell>
                <div className="flex justify-end">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Download ${o.key}`}
                    onClick={() => download(instance, bucket, o.key)}
                  >
                    <DownloadIcon />
                  </Button>
                  <ConfirmDelete
                    what={`s3://${bucket}/${o.key}`}
                    onConfirm={() => deleteObject.mutateAsync(o.key)}
                  />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {objects.hasNextPage && (
        <Button
          variant="outline"
          className="self-center"
          disabled={objects.isFetchingNextPage}
          onClick={() => objects.fetchNextPage()}
        >
          {objects.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  )
}

/** Every version and delete marker under the prefix, by folder, newest first per key. */
function VersionList({ instance, bucket, prefix, shown, onOpenPrefix, onOpenObject }: ListProps) {
  const versions = useVersions(instance, bucket, prefix, true)
  if (versions.isPending) return <Skeleton className="h-24" />
  if (versions.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list the versions</AlertTitle>
        <AlertDescription>{errorMessage(versions.error)}</AlertDescription>
      </Alert>
    )
  }
  const pages = versions.data.pages
  const prefixes = pages.flatMap((p) => p.prefixes)
  const rows = pages.flatMap((p) => p.rows).filter((r) => r.key !== prefix)
  if (prefixes.length === 0 && rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No versions under this prefix.</p>
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Table aria-label="Versions under the prefix">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Version</TableHead>
            <TableHead className="text-right">Size</TableHead>
            <TableHead>Modified</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {prefixes.map((p) => (
            <TableRow key={p}>
              <TableCell colSpan={4}>
                <Button variant="link" className="h-auto px-0" onClick={() => onOpenPrefix(p)}>
                  <FolderIcon data-icon="inline-start" />
                  {baseName(p, prefix)}
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {rows.map((r) => (
            <TableRow
              key={`${r.key}@${r.versionId}`}
              data-state={
                shown?.key === r.key && (shown.versionId ?? "") === (r.latest ? "" : r.versionId)
                  ? "selected"
                  : undefined
              }
            >
              <TableCell>
                {r.deleteMarker ? (
                  <span className="text-muted-foreground">{baseName(r.key, prefix)}</span>
                ) : (
                  <Button
                    variant="link"
                    className="h-auto px-0 text-foreground"
                    onClick={() =>
                      onOpenObject({
                        bucket,
                        key: r.key,
                        versionId: r.latest ? undefined : r.versionId,
                      })
                    }
                  >
                    {baseName(r.key, prefix)}
                  </Button>
                )}
              </TableCell>
              <TableCell className="font-mono text-xs">
                {r.versionId === "null" ? "null" : `${r.versionId.slice(0, 8)}…`}
                {r.latest && <Badge className="ml-2">Latest</Badge>}
                {r.deleteMarker && (
                  <Badge variant="outline" className="ml-2">
                    Delete marker
                  </Badge>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {r.size !== undefined && formatFileSize(r.size)}
              </TableCell>
              <TableCell className="text-muted-foreground">
                {r.modified && formatDate(r.modified)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {versions.hasNextPage && (
        <Button
          variant="outline"
          className="self-center"
          disabled={versions.isFetchingNextPage}
          onClick={() => versions.fetchNextPage()}
        >
          {versions.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  )
}

/** Saves an object to a file the person picks in a save dialog. */
async function download(instance: string, bucket: string, key: string) {
  try {
    const outcome = await s3.download(instance, bucket, key)
    if (!outcome.canceled) {
      toast.success(`Saved ${key}`, { description: outcome.path })
    }
  } catch (err) {
    toast.error(`Couldn't download ${key}`, { description: errorMessage(err) })
  }
}
