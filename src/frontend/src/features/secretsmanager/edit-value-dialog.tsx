import { PencilIcon } from "lucide-react"
import { useState } from "react"

import type { SecretValue } from "@/api/secretsmanager/client"
import { usePutSecretValue, useRevealSecretValue } from "@/api/secretsmanager/queries"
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
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { SecretValueField } from "./secret-value-field"
import {
  draftFromValue,
  draftProblem,
  draftValue,
  emptyDraft,
  type ValueDraft,
} from "./value-draft"

/**
 * Stores a new value (PutSecretValue): a new version, which becomes
 * AWSCURRENT. The editor starts from the current value, read when the dialog
 * opens (a person asked for it), so one field can change without retyping the rest.
 */
export function EditValueDialog({
  instance,
  secret,
  onSaved,
}: {
  instance: string
  secret: string
  onSaved: () => void
}) {
  const [open, setOpen] = useState(false)
  const current = useRevealSecretValue(instance, secret)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      current.mutate()
    } else {
      current.reset()
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <PencilIcon data-icon="inline-start" />
        Edit value
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit the value of {secret}</DialogTitle>
          <DialogDescription>
            Saving creates a new version labeled AWSCURRENT; the current one becomes AWSPREVIOUS.
            In {instance} only.
          </DialogDescription>
        </DialogHeader>
        {current.isPending || current.isIdle ? (
          <Skeleton className="h-32" />
        ) : (
          // Keyed by what was read, so the form starts from it.
          <ValueForm
            key={current.data?.versionId ?? "none"}
            instance={instance}
            secret={secret}
            current={current.data}
            readError={current.isError ? errorMessage(current.error) : undefined}
            onSaved={() => {
              onOpenChange(false)
              onSaved()
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The draft a stored value starts the editor from: its text, or nothing for a binary one. */
function startingDraft(current: SecretValue | undefined): ValueDraft {
  if (current?.text === undefined) return emptyDraft()
  return draftFromValue(current.text)
}

function ValueForm({
  instance,
  secret,
  current,
  readError,
  onSaved,
}: {
  instance: string
  secret: string
  current: SecretValue | undefined
  readError: string | undefined
  onSaved: () => void
}) {
  const [draft, setDraft] = useState(() => startingDraft(current))
  const put = usePutSecretValue(instance, secret)
  const problem = draftProblem(draft)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await put.mutateAsync(draftValue(draft))
    } catch {
      return // shown under the form
    }
    toast.success(`Stored a new value for ${secret}`)
    onSaved()
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field>
        <FieldLabel htmlFor="edit-secret-value">Value</FieldLabel>
        <SecretValueField
          instance={instance}
          id="edit-secret-value"
          draft={draft}
          onChange={setDraft}
        />
        {readError && (
          <FieldDescription>
            Couldn't read the current value ({readError}), so the editor starts empty.
          </FieldDescription>
        )}
        {current?.binaryBytes !== undefined && (
          <FieldDescription>
            The current value is binary ({current.binaryBytes} bytes); saving replaces it with
            text.
          </FieldDescription>
        )}
      </Field>
      {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
      <DialogFooter>
        <Button type="submit" title={problem} disabled={problem !== undefined || put.isPending}>
          {put.isPending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  )
}
