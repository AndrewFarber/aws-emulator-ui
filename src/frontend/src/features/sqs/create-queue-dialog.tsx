import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateQueue } from "@/api/sqs/queries"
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
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The suffix SQS requires on a FIFO queue's name. */
const fifoSuffix = ".fifo"

export function CreateQueueDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [fifo, setFifo] = useState(false)
  const create = useCreateQueue(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setFifo(false)
      create.reset()
    }
  }

  // A FIFO queue's name ends in .fifo; add it rather than make people type it.
  const queue =
    fifo && !name.trim().endsWith(fifoSuffix) ? `${name.trim()}${fifoSuffix}` : name.trim()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({ name: queue, fifo })
    } catch {
      return // shown under the field
    }
    toast.success(`Created queue "${queue}"`)
    onOpenChange(false)
    onCreated(queue)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create queue
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create queue</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={create.isError || undefined}>
            <FieldLabel htmlFor="queue-name">Queue name</FieldLabel>
            <Input
              id="queue-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
              aria-invalid={create.isError || undefined}
            />
            <FieldDescription>
              Up to 80 characters: letters, numbers, hyphens and underscores.
              {fifo && ` Created as ${queue}.`}
            </FieldDescription>
            {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch aria-label="FIFO queue" checked={fifo} onCheckedChange={setFifo} />
            <span>FIFO queue: messages in order, each delivered once</span>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
