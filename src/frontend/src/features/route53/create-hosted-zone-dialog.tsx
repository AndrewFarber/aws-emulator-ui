import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateHostedZone } from "@/api/route53/queries"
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

/**
 * Creates a public hosted zone. Private zones, which Route 53 associates
 * with a VPC, aren't offered here yet; the generic console creates them.
 */
export function CreateHostedZoneDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (zone: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [comment, setComment] = useState("")
  const create = useCreateHostedZone(instance)

  function onOpenChange(next: boolean) {
    if (!next && create.isPending) return
    setOpen(next)
    if (!next) {
      setName("")
      setComment("")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const domain = name.trim()
    let zone: string
    try {
      zone = await create.mutateAsync({ name: domain, comment: comment.trim() || undefined })
    } catch {
      return // shown under the form
    }
    toast.success(`Created hosted zone ${domain}`)
    onOpenChange(false)
    onCreated(zone)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create hosted zone
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create hosted zone</DialogTitle>
            <DialogDescription>
              A public zone, in {instance} only; nothing reaches real AWS. A private zone, for a
              VPC, can be created from the generic console.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="zone-name">Domain name</FieldLabel>
            <Input
              id="zone-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="example.com"
              value={name}
              onValueChange={(next) => setName(next)}
            />
            <FieldDescription>
              Route 53 answers for this name and every name under it.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="zone-comment">Comment (optional)</FieldLabel>
            <Input
              id="zone-comment"
              autoComplete="off"
              value={comment}
              onValueChange={(next) => setComment(next)}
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
