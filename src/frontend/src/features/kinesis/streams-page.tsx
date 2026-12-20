import { useNavigate } from "@tanstack/react-router"
import { PlusIcon, WavesIcon } from "lucide-react"
import { useState } from "react"

import { useCreateStream, useDeleteStream, useStreams } from "@/api/kinesis/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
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
import { errorMessage, formatDate } from "@/lib/format"

export function StreamsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const open = (stream: string) => navigate({ to: "/kinesis/streams/$stream", params: { stream } })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="streams-title">
      <PageBreadcrumb crumbs={[{ label: "Kinesis" }, { label: "Data streams" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="streams-title" className="font-heading text-lg font-medium">
          Data streams
        </h1>
        {instance && <CreateStreamDialog instance={instance} onCreated={open} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <StreamList instance={instance} onOpen={open} />}
    </section>
  )
}

function StreamList({ instance, onOpen }: { instance: string; onOpen: (name: string) => void }) {
  const streams = useStreams(instance)
  const remove = useDeleteStream(instance)
  const [filter, setFilter] = useState("")
  if (streams.isPending) return <Skeleton className="h-16" />
  if (streams.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list streams</AlertTitle>
        <AlertDescription>{errorMessage(streams.error)}</AlertDescription>
      </Alert>
    )
  }
  if (streams.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <WavesIcon />
          </EmptyMedia>
          <EmptyTitle>No streams yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const needle = filter.trim().toLowerCase()
  const shown = streams.data.filter((s) => s.name.toLowerCase().includes(needle))
  return (
    <div className="flex flex-col gap-3">
      <Input
        aria-label="Filter streams"
        placeholder="Filter by name"
        className="sm:max-w-xs"
        value={filter}
        onValueChange={(value) => setFilter(value)}
      />
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">No stream&apos;s name contains “{filter}”.</p>
      ) : (
        <Table aria-label="Streams">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Capacity mode</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((s) => (
              <TableRow key={s.arn}>
                <TableCell>
                  <Button variant="link" className="h-auto px-0" onClick={() => onOpen(s.name)}>
                    {s.name}
                  </Button>
                </TableCell>
                <TableCell>
                  <Badge variant={s.status === "ACTIVE" ? "secondary" : "outline"}>
                    {s.status}
                  </Badge>
                </TableCell>
                <TableCell>{s.onDemand ? "On demand" : "Provisioned"}</TableCell>
                <TableCell className="text-sm">{s.created ? formatDate(s.created) : "—"}</TableCell>
                <TableCell>
                  <ConfirmDelete
                    what={`stream "${s.name}"`}
                    description="Its records and its enhanced fan-out consumers go with it."
                    onConfirm={() => remove.mutateAsync(s.name)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

/** Creates a stream: on demand, as the AWS console starts, or with a number of shards. */
function CreateStreamDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [onDemand, setOnDemand] = useState(true)
  const [shards, setShards] = useState("1")
  const create = useCreateStream(instance)
  const shardCount = Number(shards)
  const shardsOk = onDemand || (Number.isInteger(shardCount) && shardCount >= 1)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setOnDemand(true)
      setShards("1")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const stream = name.trim()
    try {
      await create.mutateAsync({ name: stream, onDemand, shards: shardCount })
    } catch {
      return // shown under the form
    }
    toast.success(`Created stream ${stream}`)
    onOpenChange(false)
    onCreated(stream)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create stream
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create stream</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={create.isError || undefined}>
            <FieldLabel htmlFor="stream-name">Stream name</FieldLabel>
            <Input
              id="stream-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
            {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch aria-label="On demand" checked={onDemand} onCheckedChange={setOnDemand} />
            <span>
              On demand: shards follow the traffic. Off, the stream has the shards you set.
            </span>
          </div>
          {!onDemand && (
            <Field data-invalid={shardsOk ? undefined : true}>
              <FieldLabel htmlFor="stream-shards">Shards</FieldLabel>
              <Input
                id="stream-shards"
                type="number"
                min={1}
                className="w-32"
                value={shards}
                onValueChange={(value) => setShards(value)}
              />
              <FieldDescription>Each takes 1 MB or 1,000 records a second.</FieldDescription>
            </Field>
          )}
          <DialogFooter>
            <Button type="submit" disabled={name.trim() === "" || !shardsOk || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
