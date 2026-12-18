import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateIamUser } from "@/api/iam/queries"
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

/** Creates a user, then opens it. */
export function CreateUserDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (user: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [path, setPath] = useState("")
  const create = useCreateIamUser(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setPath("")
      create.reset()
    }
  }

  const user = name.trim()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({ name: user, path: path.trim() || undefined })
    } catch {
      return // shown under the form
    }
    toast.success(`Created user ${user}`)
    onOpenChange(false)
    onCreated(user)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create user
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create user</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={create.isError || undefined}>
            <FieldLabel htmlFor="user-name">User name</FieldLabel>
            <Input
              id="user-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
              aria-invalid={create.isError || undefined}
            />
            <FieldDescription>Letters, numbers and +=,.@_- only.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="user-path">Path (optional)</FieldLabel>
            <Input
              id="user-path"
              autoComplete="off"
              spellCheck={false}
              placeholder="/"
              value={path}
              onValueChange={(value) => setPath(value)}
            />
            <FieldDescription>
              Groups users, such as /engineering/. Starts and ends with /.
            </FieldDescription>
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!user || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
