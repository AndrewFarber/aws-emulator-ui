import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateLogGroup } from "@/api/cloudwatchlogs/queries"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { RetentionSelect } from "./retention-select"

/** Creates a log group, with an optional retention period. */
export function CreateLogGroupDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [retention, setRetention] = useState<number | undefined>(undefined)
  const create = useCreateLogGroup(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setRetention(undefined)
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const group = name.trim()
    try {
      await create.mutateAsync({ name: group, retention })
    } catch {
      return // shown under the form
    }
    toast.success(`Created log group "${group}"`)
    onOpenChange(false)
    onCreated(group)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create log group
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create log group</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={create.isError || undefined}>
            <FieldLabel htmlFor="log-group-name">Name</FieldLabel>
            <Input
              id="log-group-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="/app/web"
              value={name}
              onValueChange={(value) => setName(value)}
              aria-invalid={create.isError || undefined}
            />
            <FieldDescription>
              Up to 512 characters: letters, numbers and _ - / . # (Lambda uses /aws/lambda/name).
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Retention</FieldLabel>
            <RetentionSelect value={retention} onChange={setRetention} className="w-full" />
            <FieldDescription>Events older than this are deleted.</FieldDescription>
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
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
