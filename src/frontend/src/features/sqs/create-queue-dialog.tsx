import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { fifoSuffix } from "@/api/sqs/map"
import { useCreateQueue } from "@/api/sqs/queries"
import {
  newQueueSettings,
  type Pair,
  type SettingsForm,
  settingsProblems,
} from "@/api/sqs/settings"
import type { RegionParams } from "@/api/types"
import { useFormDialog } from "@/components/form-dialog"
import { pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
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
import { whereText } from "@/lib/region-choice"
import { SettingsFields } from "./settings-fields"

/**
 * Creates a queue: its type and name, then its configuration, a dead-letter
 * queue and tags. Numbers left empty keep SQS's defaults.
 */
export function CreateQueueDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (name: string) => void
}) {
  const [name, setName] = useState("")
  const [fifo, setFifo] = useState(false)
  const [settings, setSettings] = useState<SettingsForm>(newQueueSettings)
  const [tags, setTags] = useState<Pair[]>([])
  const create = useCreateQueue(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setFifo(false)
      setSettings(newQueueSettings)
      setTags([])
    },
  })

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

  async function save() {
    await create.mutateAsync({ name: queue, fifo, settings, tags })
    toast.success(`Created queue "${queue}"`)
    onCreated(queue)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create queue
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={dialog.submit(save)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create queue</DialogTitle>
            <DialogDescription>
              In {whereText(where)} only; nothing reaches real AWS.
            </DialogDescription>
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
            where={where}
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
