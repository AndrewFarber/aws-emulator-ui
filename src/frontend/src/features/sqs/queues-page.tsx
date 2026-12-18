import { useNavigate } from "@tanstack/react-router"
import { EraserIcon, InboxIcon, RefreshCwIcon } from "lucide-react"
import { useState } from "react"

import type { Queue, QueueDetails, QueueSettings } from "@/api/sqs/client"
import {
  useDeleteQueue,
  usePurgeQueue,
  useQueueAttributes,
  useQueues,
  useRefreshQueueAttributes,
} from "@/api/sqs/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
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
import { errorMessage } from "@/lib/format"
import { CreateQueueDialog } from "./create-queue-dialog"
import { countsPollLimit, deadLetterSources, filterQueues, pollsCounts } from "./queue-list"

/** The suffix SQS requires on a FIFO queue's name. */
const fifoSuffix = ".fifo"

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
  const [filter, setFilter] = useState("")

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
  const shown = filterQueues(queues.data, filter)
  return (
    <div className="flex flex-col gap-3">
      <Input
        aria-label="Filter queues"
        placeholder="Filter by name"
        className="sm:max-w-xs"
        value={filter}
        onValueChange={(value) => setFilter(value)}
      />
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">No queue&apos;s name contains “{filter}”.</p>
      ) : (
        <CountedTable instance={instance} queues={shown} onOpen={onOpen} />
      )}
    </div>
  )
}

/**
 * The listed queues with their counts and dead-letter queues, one
 * GetQueueAttributes each: polled for up to 50 queues, read on demand above.
 */
function CountedTable({
  instance,
  queues,
  onOpen,
}: {
  instance: string
  queues: Queue[]
  onOpen: (queue: string) => void
}) {
  const poll = pollsCounts(queues.length)
  const [loaded, setLoaded] = useState(false)
  const urls = queues.map((q) => q.url)
  const attributes = useQueueAttributes(instance, urls, { poll, loaded })
  const refresh = useRefreshQueueAttributes(instance)
  const rows = queues.map((queue, i) => ({ ...queue, read: attributes[i] }))
  const sources = deadLetterSources(
    rows.map((row) => ({ name: row.name, settings: row.read?.data?.settings })),
  )

  return (
    <div className="flex flex-col gap-2">
      {!poll && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>
            Counts aren&apos;t refreshed on their own for more than {countsPollLimit} queues; filter
            the list, or read them now.
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => (loaded ? refresh() : setLoaded(true))}
          >
            <RefreshCwIcon data-icon="inline-start" />
            {loaded ? "Refresh counts" : "Load counts"}
          </Button>
        </div>
      )}
      <Table aria-label="Queues">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead className="text-right">Available</TableHead>
            <TableHead className="text-right">In flight</TableHead>
            <TableHead className="text-right">Delayed</TableHead>
            <TableHead>Dead-letter queue</TableHead>
            <TableHead className="w-28">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <QueueRow
              key={row.url}
              instance={instance}
              queue={row}
              details={row.read?.data?.details}
              settings={row.read?.data?.settings}
              failed={row.read?.isError ?? false}
              sources={row.read?.data ? (sources.get(row.read.data.settings.arn) ?? []) : []}
              onOpen={onOpen}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function QueueRow({
  instance,
  queue,
  details,
  settings,
  failed,
  sources,
  onOpen,
}: {
  instance: string
  queue: Queue
  /** Undefined until read (or when counts aren't loaded). */
  details: QueueDetails | undefined
  settings: QueueSettings | undefined
  failed: boolean
  /** The queues that use this one as their dead-letter queue. */
  sources: string[]
  onOpen: (queue: string) => void
}) {
  const deleteQueue = useDeleteQueue(instance)
  const purge = usePurgeQueue(instance)
  const count = (value: number | undefined) => (failed ? "—" : (value ?? "…"))

  let deadLetter: React.ReactNode = settings ? "—" : ""
  if (settings?.deadLetter) {
    const deadLetterName = settings.deadLetter.name
    deadLetter = (
      <Button
        variant="link"
        size="xs"
        className="h-auto px-0"
        onClick={() => onOpen(deadLetterName)}
      >
        {deadLetterName}
      </Button>
    )
  } else if (sources.length > 0) {
    deadLetter = (
      <span className="text-muted-foreground">
        for {sources.length === 1 ? sources[0] : `${sources.length} queues`}
      </span>
    )
  }

  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-2">
          <Button variant="link" className="h-auto px-0" onClick={() => onOpen(queue.name)}>
            {queue.name}
          </Button>
          {queue.name.endsWith(fifoSuffix) && <Badge variant="secondary">FIFO</Badge>}
        </div>
      </TableCell>
      <TableCell className="text-right tabular-nums">{count(details?.available)}</TableCell>
      <TableCell className="text-right tabular-nums">{count(details?.inFlight)}</TableCell>
      <TableCell className="text-right tabular-nums">{count(details?.delayed)}</TableCell>
      <TableCell className="text-sm">{deadLetter}</TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          <CopyButton text={queue.url} what={`URL of ${queue.name}`} />
          <ConfirmButton
            trigger={
              <Button variant="ghost" size="icon-sm" aria-label={`Purge queue "${queue.name}"`} />
            }
            title={`Purge ${queue.name}?`}
            description="Every message in the queue is deleted. SQS allows one purge a minute."
            confirmLabel="Purge"
            agentConfirm={`Deletes every message in queue ${queue.name}`}
            done={`Purged ${queue.name}`}
            failed={`Couldn't purge ${queue.name}`}
            onConfirm={() => purge.mutateAsync(queue.url)}
          >
            <EraserIcon />
          </ConfirmButton>
          <ConfirmDelete
            what={`queue "${queue.name}"`}
            description="Its messages are deleted with it."
            onConfirm={() => deleteQueue.mutateAsync(queue.url)}
          />
        </div>
      </TableCell>
    </TableRow>
  )
}
