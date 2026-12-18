import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateKeyValueStore } from "@/api/cloudfront-functions/queries"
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

/** A store name CloudFront accepts: 1 to 64 letters, numbers, hyphens and underscores. */
const namePattern = /^[a-zA-Z0-9_-]{1,64}$/

/** Creates a key value store; the list shows it PROVISIONING until it's READY. */
export function CreateStoreDialog({ instance }: { instance: string }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [comment, setComment] = useState("")
  const create = useCreateKeyValueStore(instance)

  function onOpenChange(next: boolean) {
    if (!next && create.isPending) return
    setOpen(next)
    if (!next) {
      setName("")
      setComment("")
      create.reset()
    }
  }

  const nameValid = namePattern.test(name.trim())

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const storeName = name.trim()
    try {
      await create.mutateAsync({ name: storeName, comment: comment.trim() })
    } catch {
      return // shown under the form
    }
    toast.success(`Created key value store "${storeName}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create key value store
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create key value store</DialogTitle>
            <DialogDescription>
              Keys a CloudFront function reads at the edge. In {instance} only; nothing reaches real
              AWS.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={(name !== "" && !nameValid) || undefined}>
            <FieldLabel htmlFor="kvs-name">Name</FieldLabel>
            <Input
              id="kvs-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
              aria-invalid={(name !== "" && !nameValid) || undefined}
            />
            <FieldDescription>
              Up to 64 characters: letters, numbers, hyphens and underscores.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="kvs-comment">Comment</FieldLabel>
            <Input
              id="kvs-comment"
              autoComplete="off"
              value={comment}
              onValueChange={(value) => setComment(value)}
            />
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!nameValid || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
