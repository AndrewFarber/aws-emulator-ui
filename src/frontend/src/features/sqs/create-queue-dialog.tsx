import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateQueue } from "@/api/sqs/queries"
import {
  newQueueSettings,
  type Pair,
  type SettingsForm,
  settingsProblems,
} from "@/api/sqs/settings"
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
import { pairsProblem } from "@/features/s3/objects"
import { PairsEditor } from "@/features/s3/pairs-editor"
import { errorMessage } from "@/lib/format"
import { SettingsFields } from "./settings-fields"

/** The suffix SQS requires on a FIFO queue's name. */
const fifoSuffix = ".fifo"

/**
 * Creates a queue: its type and name, then its configuration, a dead-letter
 * queue and tags. Numbers left empty keep SQS's defaults.
 */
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
  const [settings, setSettings] = useState<SettingsForm>(newQueueSettings)
  const [tags, setTags] = useState<Pair[]>([])
  const create = useCreateQueue(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setFifo(false)
      setSettings(newQueueSettings)
      setTags([])
      create.reset()
    }
  }

  // A FIFO queue's name ends in .fifo; add it rather than make people type it.
  const queue =
    fifo && !name.trim().endsWith(fifoSuffix) ? `${name.trim()}${fifoSuffix}` : name.trim()
  const problems = settingsProblems(settings)
  const tagsProblem = tags.length > 0 ? pairsProblem(tags) : undefined
  const ready = name.trim() !== "" && Object.keys(problems).length === 0 && !tagsProblem

  // A dead-letter queue is of the queue's type, so switching the type clears it.
  function onFifoChange(next: boolean) {
    setFifo(next)
    setSettings((form) => ({ ...form, deadLetterQueue: "", contentBasedDeduplication: false }))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({ name: queue, fifo, settings, tags })
    } catch {
      return // shown under the form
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create queue</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-3 text-sm">
            <Switch aria-label="FIFO queue" checked={fifo} onCheckedChange={onFifoChange} />
            <span>FIFO queue: messages in order, each delivered once. It can't change later.</span>
          </div>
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
          <SettingsFields
            instance={instance}
            fifo={fifo}
            form={settings}
            onChange={setSettings}
            problems={problems}
            placeholders
            policies={false}
          />
          <Field>
            <FieldLabel>Tags</FieldLabel>
            <PairsEditor pairs={tags} onChange={setTags} what="tag" />
            {tagsProblem && <FieldError>{tagsProblem}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={!ready || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
