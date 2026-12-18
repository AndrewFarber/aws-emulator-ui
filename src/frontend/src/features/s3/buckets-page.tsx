import { useNavigate } from "@tanstack/react-router"
import { DatabaseIcon } from "lucide-react"

import { useBuckets, useDeleteBucket } from "@/api/s3/queries"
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
import { CreateBucketDialog } from "./create-bucket-dialog"
import { EmptyBucketDialog } from "./empty-bucket-dialog"

export function BucketsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openBucket = (bucket: string) => navigate({ to: "/s3/$bucket", params: { bucket } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="buckets-title">
      <PageBreadcrumb crumbs={[{ label: "S3" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="buckets-title" className="font-heading text-lg font-medium">
          S3 buckets
        </h1>
        {instance && <CreateBucketDialog instance={instance} onCreated={openBucket} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <BucketTable instance={instance} onOpen={openBucket} />}
    </section>
  )
}

function BucketTable({ instance, onOpen }: { instance: string; onOpen: (bucket: string) => void }) {
  const buckets = useBuckets(instance)
  const deleteBucket = useDeleteBucket(instance)

  if (buckets.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (buckets.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list buckets</AlertTitle>
        <AlertDescription>{errorMessage(buckets.error)}</AlertDescription>
      </Alert>
    )
  }
  if (buckets.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <DatabaseIcon />
          </EmptyMedia>
          <EmptyTitle>No buckets yet</EmptyTitle>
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
          <TableHead>Created</TableHead>
          <TableHead className="w-20">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {buckets.data.map((b) => (
          <TableRow key={b.name}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(b.name)}>
                {b.name}
              </Button>
            </TableCell>
            <TableCell className="text-muted-foreground">{formatDate(b.created)}</TableCell>
            <TableCell>
              <div className="flex justify-end">
                <EmptyBucketDialog instance={instance} bucket={b.name} />
                <ConfirmDelete
                  what={`bucket "${b.name}"`}
                  description="S3 only deletes empty buckets; empty it first."
                  onConfirm={() => deleteBucket.mutateAsync(b.name)}
                />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
