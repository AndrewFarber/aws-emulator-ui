import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreatePoolGroup } from "@/api/cognito/queries"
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** Creates a group in a user pool. */
export function CreateGroupDialog({ instance, pool }: { instance: string; pool: string }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const create = useCreatePoolGroup(instance, pool)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setDescription("")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({ name: name.trim(), description: description.trim() })
    } catch {
      return // shown under the form
    }
    toast.success(`Created group "${name.trim()}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create group
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create group</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="cognito-group-name">Group name</FieldLabel>
            <Input
              id="cognito-group-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="cognito-group-description">Description</FieldLabel>
            <Input
              id="cognito-group-description"
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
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
