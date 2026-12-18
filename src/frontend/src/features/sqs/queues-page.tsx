import { useNavigate } from "@tanstack/react-router"
import { InboxIcon } from "lucide-react"

import { useDeleteQueue, useQueues } from "@/api/sqs/queries"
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
import { errorMessage } from "@/lib/format"
import { CreateQueueDialog } from "./create-queue-dialog"

export function QueuesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openQueue = (queue: string) => navigate({ to: "/sqs/$queue", params: { queue } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="queues-title">
      <PageBreadcrumb crumbs={[{ label: "SQS" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="queues-title" className="font-heading text-lg font-medium">
          SQS queues
        </h1>
        {instance && <CreateQueueDialog instance={instance} onCreated={openQueue} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <QueueTable instance={instance} onOpen={openQueue} />}
    </section>
  )
}

function QueueTable({ instance, onOpen }: { instance: string; onOpen: (queue: string) => void }) {
  const queues = useQueues(instance)
  const deleteQueue = useDeleteQueue(instance)

  if (queues.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (queues.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list queues</AlertTitle>
        <AlertDescription>{errorMessage(queues.error)}</AlertDescription>
      </Alert>
    )
  }
  if (queues.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle>No queues yet</EmptyTitle>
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
          <TableHead>URL</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {queues.data.map((q) => (
          <TableRow key={q.url}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(q.name)}>
                {q.name}
              </Button>
            </TableCell>
            <TableCell className="font-mono text-xs text-muted-foreground">{q.url}</TableCell>
            <TableCell>
              <ConfirmDelete
                what={`queue "${q.name}"`}
                description="Its messages are deleted with it."
                onConfirm={() => deleteQueue.mutateAsync(q.url)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
