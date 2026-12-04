import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import {
  DownloadIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  SettingsIcon,
} from "lucide-react"
import { Fragment } from "react"

import { s3 } from "@/api/client"
import { useDeleteObject, useObjects } from "@/api/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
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
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate, formatFileSize } from "@/lib/format"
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
  const prefix = useSearch({ from: "/s3/$bucket", select: (s) => s.prefix ?? "" })
  const navigate = useNavigate({ from: "/s3/$bucket" })
  // Another folder of this bucket; "" is the bucket root.
  const openPrefix = (p: string) => navigate({ search: p ? { prefix: p } : {} })
  const objects = useObjects(instance, bucket, prefix)
  const deleteObject = useDeleteObject(instance, bucket)

  const pages = objects.data?.pages ?? []
  const prefixes = pages.flatMap((p) => p.prefixes)
  // An object whose key is the prefix itself is a "folder" placeholder (the
  // AWS console makes them); it has no name to show here.
  const items = pages.flatMap((p) => p.objects).filter((o) => o.key !== prefix)
  const steps = prefixSteps(prefix)

  return (
    <section className="flex flex-col gap-4" aria-labelledby="objects-title">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <Button
              variant="link"
              size="xs"
              className="px-0"
              onClick={() => navigate({ to: "/s3" })}
            >
              Buckets
            </Button>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            {steps.length === 0 ? (
              <BreadcrumbPage>{bucket}</BreadcrumbPage>
            ) : (
              <Button variant="link" size="xs" className="px-0" onClick={() => openPrefix("")}>
                {bucket}
              </Button>
            )}
          </BreadcrumbItem>
          {steps.map((step, i) => (
            <Fragment key={step.prefix}>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                {i === steps.length - 1 ? (
                  <BreadcrumbPage>{step.label}</BreadcrumbPage>
                ) : (
                  <Button
                    variant="link"
                    size="xs"
                    className="px-0"
                    onClick={() => openPrefix(step.prefix)}
                  >
                    {step.label}
                  </Button>
                )}
              </BreadcrumbItem>
            </Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex items-center justify-between gap-4">
        <h1 id="objects-title" className="truncate font-heading text-lg font-medium">
          s3://{bucket}/{prefix}
        </h1>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => navigate({ to: "/s3/$bucket/settings", params: { bucket } })}
          >
            <SettingsIcon data-icon="inline-start" />
            Settings
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh"
            disabled={objects.isFetching}
            onClick={() => objects.refetch()}
          >
            <RefreshCwIcon className={objects.isFetching ? "animate-spin" : undefined} />
          </Button>
          <UploadDialog instance={instance} bucket={bucket} prefix={prefix} />
        </div>
      </div>

      {objects.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : objects.isError ? (
        <Alert variant="destructive">
          <AlertTitle>
            Couldn't list s3://{bucket}/{prefix}
          </AlertTitle>
          <AlertDescription>{errorMessage(objects.error)}</AlertDescription>
        </Alert>
      ) : prefixes.length === 0 && items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FolderOpenIcon />
            </EmptyMedia>
            <EmptyTitle>{prefix ? "Nothing under this prefix" : "This bucket is empty"}</EmptyTitle>
            <EmptyDescription>Upload files to add objects.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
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
                    <Button variant="link" className="h-auto px-0" onClick={() => openPrefix(p)}>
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
                <TableRow key={o.key}>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5">
                      <FileIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                      {baseName(o.key, prefix)}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatFileSize(o.size)}
                  </TableCell>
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
        </>
      )}
    </section>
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
