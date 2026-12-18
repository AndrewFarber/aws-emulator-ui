import { PencilIcon } from "lucide-react"
import { useState } from "react"

import { usePutSecretValue } from "@/api/secretsmanager/queries"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { draftProblem, draftValue, emptyDraft, SecretValueField } from "./secret-value-field"

/** Stores a new value (PutSecretValue): a new version, which becomes AWSCURRENT. */
export function NewValueDialog({
  instance,
  secret,
  onSaved,
}: {
  instance: string
  secret: string
  onSaved: () => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(emptyDraft)
  const put = usePutSecretValue(instance, secret)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setDraft(emptyDraft())
      put.reset()
    }
  }

  const problem = draftProblem(draft)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await put.mutateAsync(draftValue(draft))
    } catch {
      return // shown under the form
    }
    toast.success(`Stored a new value for ${secret}`)
    onOpenChange(false)
    onSaved()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PencilIcon data-icon="inline-start" />
        New value
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New value for {secret}</DialogTitle>
            <DialogDescription>
              Creates a new version labeled AWSCURRENT; the current one becomes AWSPREVIOUS. In{" "}
              {instance} only.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="new-secret-value">Value</FieldLabel>
            <SecretValueField id="new-secret-value" draft={draft} onChange={setDraft} />
          </Field>
          {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" title={problem} disabled={problem !== undefined || put.isPending}>
              {put.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
