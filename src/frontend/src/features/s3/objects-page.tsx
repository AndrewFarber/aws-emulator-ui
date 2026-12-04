import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { DownloadIcon, FileIcon, FolderIcon, FolderOpenIcon, RefreshCwIcon } from "lucide-react"
import { Fragment } from "react"

import { api } from "@/api/client"
import { isEmulatorOffline, useDeleteObject, useObjects } from "@/api/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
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
import { errorMessage, formatDate, formatFileSize } from "@/lib/format"
import { baseName, prefixSteps } from "./paths"
import { UploadDialog } from "./upload-dialog"

export function ObjectsPage() {
  const { bucket } = useParams({ from: "/s3/$bucket" })
  const prefix = useSearch({ from: "/s3/$bucket", select: (s) => s.prefix ?? "" })
  const navigate = useNavigate({ from: "/s3/$bucket" })
  // Another folder of this bucket; "" is the bucket root.
  const openPrefix = (p: string) => navigate({ search: p ? { prefix: p } : {} })
  const objects = useObjects(bucket, prefix)
  const deleteObject = useDeleteObject(bucket)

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
            size="icon"
            aria-label="Refresh"
            disabled={objects.isFetching}
            onClick={() => objects.refetch()}
          >
            <RefreshCwIcon className={objects.isFetching ? "animate-spin" : undefined} />
          </Button>
          <UploadDialog bucket={bucket} prefix={prefix} />
        </div>
      </div>

      {objects.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : objects.isError && isEmulatorOffline(objects.error) ? null : objects.isError ? (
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
                        render={<a href={api.s3.downloadUrl(bucket, o.key)} download />}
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
