import { useNavigate } from "@tanstack/react-router"
import { DatabaseIcon } from "lucide-react"

import { isEmulatorOffline, useBuckets, useDeleteBucket } from "@/api/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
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

export function BucketsPage() {
  const buckets = useBuckets()
  const deleteBucket = useDeleteBucket()
  const navigate = useNavigate()
  const openBucket = (bucket: string) => navigate({ to: "/s3/$bucket", params: { bucket } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="buckets-title">
      <div className="flex items-center justify-between gap-4">
        <h1 id="buckets-title" className="font-heading text-lg font-medium">
          S3 buckets
        </h1>
        <CreateBucketDialog onCreated={openBucket} />
      </div>

      {buckets.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : buckets.isError && isEmulatorOffline(buckets.error) ? null : buckets.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't list buckets</AlertTitle>
          <AlertDescription>{errorMessage(buckets.error)}</AlertDescription>
        </Alert>
      ) : buckets.data.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <DatabaseIcon />
            </EmptyMedia>
            <EmptyTitle>No buckets yet</EmptyTitle>
            <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {buckets.data.map((b) => (
              <TableRow key={b.name}>
                <TableCell>
                  <Button variant="link" className="h-auto px-0" onClick={() => openBucket(b.name)}>
                    {b.name}
                  </Button>
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDate(b.created)}</TableCell>
                <TableCell>
                  <ConfirmDelete
                    what={`bucket "${b.name}"`}
                    description="S3 only deletes empty buckets; delete its objects first."
                    onConfirm={() => deleteBucket.mutateAsync(b.name)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
