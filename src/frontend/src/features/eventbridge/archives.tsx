import { ArchiveIcon, RotateCcwIcon } from "lucide-react"
import { useState } from "react"

import type { EventBus } from "@/api/eventbridge/client"
import {
  useArchives,
  useCreateArchive,
  useDeleteArchive,
  useReplay,
  useStartReplay,
} from "@/api/eventbridge/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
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
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { archiveArn } from "./events"
import { jsonObjectError } from "./json"

/** The time windows a replay offers, back from now. */
const replayWindows = [
  { label: "the last hour", ms: 60 * 60 * 1000 },
  { label: "the last day", ms: 24 * 60 * 60 * 1000 },
] as const

/** A bus's archives: how many events each holds; create one; replay a window of it. */
export function Archives({ instance, bus }: { instance: string; bus: EventBus }) {
  const archives = useArchives(instance, bus.arn)
  const remove = useDeleteArchive(instance)
  const start = useStartReplay(instance)
  const [replay, setReplay] = useState<string>()
  const replayState = useReplay(instance, replay)

  async function onReplay(archive: string, ms: number) {
    const name = `${archive}-${Date.now()}`
    const end = new Date()
    try {
      await start.mutateAsync({
        name,
        archiveArn: archiveArn(bus.arn, archive),
        busArn: bus.arn,
        start: new Date(end.getTime() - ms),
        end,
      })
    } catch (err) {
      toast.error(`Couldn't replay ${archive}`, { description: errorMessage(err) })
      return
    }
    setReplay(name)
  }

  return (
    <section aria-labelledby="archives-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="archives-title" className="font-heading font-medium">
          Archives
        </h2>
        <CreateArchiveDialog instance={instance} bus={bus} />
      </div>
      {archives.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t list archives</AlertTitle>
          <AlertDescription>{errorMessage(archives.error)}</AlertDescription>
        </Alert>
      )}
      {archives.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No archives: an archive keeps the bus&apos;s events, to send them again later.
        </p>
      )}
      {archives.data && archives.data.length > 0 && (
        <Table aria-labelledby="archives-title">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>State</TableHead>
              <TableHead className="text-right">Events</TableHead>
              <TableHead>Replay</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {archives.data.map((a) => (
              <TableRow key={a.name}>
                <TableCell>{a.name}</TableCell>
                <TableCell>
                  <Badge variant="outline">{a.state}</Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums">{a.eventCount}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {replayWindows.map((w) => (
                      <Button
                        key={w.label}
                        variant="outline"
                        size="sm"
                        disabled={start.isPending}
                        onClick={() => void onReplay(a.name, w.ms)}
                      >
                        <RotateCcwIcon data-icon="inline-start" />
                        {w.label}
                      </Button>
                    ))}
                  </div>
                </TableCell>
                <TableCell>
                  <ConfirmDelete
                    what={`archive ${a.name}`}
                    description="Its events go with it; the bus keeps working."
                    onConfirm={() => remove.mutateAsync(a.name)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {replay && replayState.data && (
        <p role="status" className="text-sm">
          Replay {replay}: {replayState.data.state}
          {replayState.data.reason && ` (${replayState.data.reason})`}. Replayed events carry a
          replay-name field and go to the rules again.
        </p>
      )}
    </section>
  )
}

function CreateArchiveDialog({ instance, bus }: { instance: string; bus: EventBus }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [pattern, setPattern] = useState("")
  const create = useCreateArchive(instance, bus.arn)
  const problem = pattern.trim() ? jsonObjectError(pattern) : undefined

  function onOpenChange(next: boolean) {
    if (!next && create.isPending) return
    setOpen(next)
    if (!next) {
      setName("")
      setPattern("")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({ name: name.trim(), pattern: pattern.trim() || undefined })
    } catch {
      return // shown under the form
    }
    toast.success(`Created archive ${name.trim()}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <ArchiveIcon data-icon="inline-start" />
        Create archive
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create archive</DialogTitle>
            <DialogDescription>
              Keeps bus {bus.name}&apos;s events, to replay them.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="archive-name">Name</FieldLabel>
            <Input
              id="archive-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={name}
              onValueChange={(next) => setName(next)}
            />
          </Field>
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="archive-pattern">Event pattern (optional)</FieldLabel>
            <Textarea
              id="archive-pattern"
              spellCheck={false}
              className="min-h-20 font-mono text-xs"
              placeholder='{"source": ["my.app"]}'
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              aria-invalid={problem ? true : undefined}
            />
            <FieldDescription>{problem ?? "Empty keeps every event."}</FieldDescription>
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              disabled={name.trim() === "" || problem !== undefined || create.isPending}
            >
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
