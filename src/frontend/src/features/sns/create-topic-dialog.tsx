import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateTopic } from "@/api/sns/queries"
import type { RegionParams } from "@/api/types"
import { useFormDialog } from "@/components/form-dialog"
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

/** The suffix SNS requires on a FIFO topic's name. */
const fifoSuffix = ".fifo"

export function CreateTopicDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (name: string) => void
}) {
  const [name, setName] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [fifo, setFifo] = useState(false)
  const [contentBasedDeduplication, setContentBasedDeduplication] = useState(true)
  const create = useCreateTopic(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setDisplayName("")
      setFifo(false)
      setContentBasedDeduplication(true)
    },
    holdWhilePending: true,
  })

  // A FIFO topic's name ends in .fifo; add it rather than make people type it.
  const topic =
    fifo && !name.trim().endsWith(fifoSuffix) ? `${name.trim()}${fifoSuffix}` : name.trim()

  async function save() {
    await create.mutateAsync({
      name: topic,
      displayName: displayName.trim(),
      fifo,
      contentBasedDeduplication,
    })
    toast.success(`Created topic "${topic}"`)
    onCreated(topic)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create topic
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={dialog.submit(save)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create topic</DialogTitle>
            <DialogDescription>
              In {whereText(where)} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={create.isError || undefined}>
            <FieldLabel htmlFor="topic-name">Topic name</FieldLabel>
            <Input
              id="topic-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
              aria-invalid={create.isError || undefined}
            />
            <FieldDescription>
              Up to 256 characters: letters, numbers, hyphens and underscores.
              {fifo && ` Created as ${topic}.`}
            </FieldDescription>
            {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="topic-display-name-new">Display name (optional)</FieldLabel>
            <Input
              id="topic-display-name-new"
              autoComplete="off"
              value={displayName}
              onValueChange={(value) => setDisplayName(value)}
            />
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch aria-label="FIFO topic" checked={fifo} onCheckedChange={setFifo} />
            <span>FIFO topic: messages in order, each delivered once, to FIFO queues</span>
          </div>
          {fifo && (
            <div className="flex items-center gap-3 text-sm">
              <Switch
                aria-label="Deduplicate by content"
                checked={contentBasedDeduplication}
                onCheckedChange={setContentBasedDeduplication}
              />
              <span>Deduplicate by content, so messages need no deduplication ID</span>
            </div>
          )}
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
