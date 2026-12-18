import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateSecret } from "@/api/secretsmanager/queries"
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
import { draftProblem, draftValue, emptyDraft, SecretValueField } from "./secret-value-field"

/** Creates a secret with a text value, typed as plain text or as key/value pairs. */
export function CreateSecretDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [draft, setDraft] = useState(emptyDraft)
  const [kmsKeyId, setKmsKeyId] = useState("")
  const create = useCreateSecret(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setDescription("")
      setDraft(emptyDraft())
      setKmsKeyId("")
      create.reset()
    }
  }

  const secret = name.trim()
  const problem = draftProblem(draft)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({
        name: secret,
        description: description.trim() || undefined,
        value: draftValue(draft),
        kmsKeyId: kmsKeyId.trim() || undefined,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created secret "${secret}"`)
    onOpenChange(false)
    onCreated(secret)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create secret
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create secret</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="secret-name">Name</FieldLabel>
            <Input
              id="secret-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
            <FieldDescription>
              Up to 512 characters: letters, numbers and /_+=.@- (for a path, such as app/db).
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="secret-description">Description (optional)</FieldLabel>
            <Input
              id="secret-description"
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="secret-value">Value</FieldLabel>
            <SecretValueField id="secret-value" draft={draft} onChange={setDraft} />
          </Field>
          <Field>
            <FieldLabel htmlFor="secret-kms-key">KMS key ID (optional)</FieldLabel>
            <Input
              id="secret-kms-key"
              autoComplete="off"
              spellCheck={false}
              value={kmsKeyId}
              onValueChange={(value) => setKmsKeyId(value)}
            />
            <FieldDescription>Blank uses the default key, aws/secretsmanager.</FieldDescription>
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              title={problem}
              disabled={!secret || problem !== undefined || create.isPending}
            >
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
