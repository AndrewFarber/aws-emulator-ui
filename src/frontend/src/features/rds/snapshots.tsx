import { CameraIcon, CopyPlusIcon } from "lucide-react"
import { useState } from "react"

import type { DbInstance, DbSnapshot } from "@/api/rds/client"
import {
  useCreateDbSnapshot,
  useDbSnapshots,
  useDeleteDbSnapshot,
  useRestoreDbSnapshot,
} from "@/api/rds/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { errorMessage, formatDate } from "@/lib/format"
import { SnapshotStatusBadge } from "./labels"

/** A DB instance's snapshots: take one, restore one to a new database, delete a manual one. */
export function Snapshots({
  instance,
  db,
  onRestored,
}: {
  instance: string
  db: DbInstance
  /** Called with the new DB instance's identifier after a restore. */
  onRestored: (identifier: string) => void
}) {
  const snapshots = useDbSnapshots(instance, db.identifier)
  const deleteSnapshot = useDeleteDbSnapshot(instance)

  let body: React.ReactNode
  if (snapshots.isPending) {
    body = <Skeleton className="h-16" />
  } else if (snapshots.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list snapshots</AlertTitle>
        <AlertDescription>{errorMessage(snapshots.error)}</AlertDescription>
      </Alert>
    )
  } else if (snapshots.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No snapshots yet.</p>
  } else {
    body = (
      <Table aria-label="Snapshots">
        <TableHeader>
          <TableRow>
            <TableHead>Snapshot</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Created</TableHead>
            <TableHead className="text-right">Storage</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {snapshots.data.map((snapshot) => (
            <TableRow key={snapshot.identifier}>
              <TableCell className="font-mono text-xs">{snapshot.identifier}</TableCell>
              <TableCell>{snapshot.type}</TableCell>
              <TableCell>
                <SnapshotStatusBadge snapshot={snapshot} />
              </TableCell>
              <TableCell className="text-muted-foreground tabular-nums">
                {snapshot.created ? formatDate(snapshot.created) : "—"}
              </TableCell>
              <TableCell className="text-right tabular-nums">{snapshot.storageGb} GiB</TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <RestoreDialog instance={instance} snapshot={snapshot} onRestored={onRestored} />
                  {/* RDS deletes its own automated snapshots; only manual ones can be. */}
                  {snapshot.type === "manual" && (
                    <ConfirmDelete
                      what={`snapshot "${snapshot.identifier}"`}
                      onConfirm={() => deleteSnapshot.mutateAsync(snapshot.identifier)}
                    />
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="snapshots-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="snapshots-title" className="font-heading font-medium">
          Snapshots
        </h2>
        <TakeSnapshotDialog instance={instance} db={db} />
      </div>
      {body}
    </section>
  )
}

/** A name for a new snapshot: the DB instance's identifier and the time, like RDS's own. */
function suggestedSnapshotName(identifier: string): string {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")
  return `${identifier}-${stamp}`
}

function TakeSnapshotDialog({ instance, db }: { instance: string; db: DbInstance }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const create = useCreateDbSnapshot(instance, db.identifier)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setName(suggestedSnapshotName(db.identifier))
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const snapshot = name.trim()
    try {
      await create.mutateAsync(snapshot)
    } catch {
      return // shown under the form
    }
    toast.success(`Taking snapshot "${snapshot}"`)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" disabled={db.status !== "available"} />}>
        <CameraIcon data-icon="inline-start" />
        Take snapshot
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Take a snapshot of {db.identifier}</DialogTitle>
            <DialogDescription>
              A manual snapshot stays until you delete it, even after the database is gone.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="rds-snapshot-name">Snapshot name</FieldLabel>
            <Input
              id="rds-snapshot-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={name.trim() === "" || create.isPending}>
              {create.isPending ? "Taking…" : "Take snapshot"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RestoreDialog({
  instance,
  snapshot,
  onRestored,
}: {
  instance: string
  snapshot: DbSnapshot
  onRestored: (identifier: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [identifier, setIdentifier] = useState("")
  const restore = useRestoreDbSnapshot(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setIdentifier("")
      restore.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const id = identifier.trim()
    try {
      await restore.mutateAsync({ snapshot: snapshot.identifier, identifier: id })
    } catch {
      return // shown under the form
    }
    toast.success(`Restoring "${snapshot.identifier}" to database "${id}"`)
    setOpen(false)
    onRestored(id)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={snapshot.status !== "available"}
            aria-label={`Restore snapshot "${snapshot.identifier}" to a new database`}
          />
        }
      >
        <CopyPlusIcon />
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Restore to a new database</DialogTitle>
            <DialogDescription>
              Creates a new DB instance from snapshot {snapshot.identifier}, with its data and
              master user. This database is left as it is.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="rds-restore-identifier">New DB instance identifier</FieldLabel>
            <Input
              id="rds-restore-identifier"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={identifier}
              onValueChange={(value) => setIdentifier(value)}
            />
            <FieldDescription>It must not be taken by another database.</FieldDescription>
          </Field>
          {restore.isError && <FieldError>{errorMessage(restore.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={identifier.trim() === "" || restore.isPending}>
              {restore.isPending ? "Restoring…" : "Restore"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
