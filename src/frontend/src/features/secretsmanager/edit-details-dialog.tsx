import { PencilIcon } from "lucide-react"
import { useState } from "react"

import type { SecretDetails } from "@/api/secretsmanager/client"
import { useUpdateSecretDetails } from "@/api/secretsmanager/queries"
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
import { KmsKeyField } from "./kms-key-field"

/** The default key's alias, which UpdateSecret takes to go back to it. */
const defaultKeyAlias = "alias/aws/secretsmanager"

/**
 * Changes a secret's description and KMS key (UpdateSecret, with no value,
 * so no new version). A new key encrypts the versions written after it.
 */
export function EditDetailsDialog({
  instance,
  secret,
  details,
}: {
  instance: string
  secret: string
  details: SecretDetails
}) {
  // The default key, by its alias or not at all, is the field's "".
  const savedKey = details.kmsKeyId === defaultKeyAlias ? "" : (details.kmsKeyId ?? "")
  const [open, setOpen] = useState(false)
  const [description, setDescription] = useState(details.description ?? "")
  const [kmsKeyId, setKmsKeyId] = useState(savedKey)
  const update = useUpdateSecretDetails(instance, secret)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      // Start from what the secret has now.
      setDescription(details.description ?? "")
      setKmsKeyId(savedKey)
      update.reset()
    }
  }

  // Send a key only when it changed; "" is the default key, named by its alias.
  const keyChanged = kmsKeyId !== savedKey
  const newKey = kmsKeyId === "" ? defaultKeyAlias : kmsKeyId

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await update.mutateAsync({ description, ...(keyChanged ? { kmsKeyId: newKey } : {}) })
    } catch {
      return // shown under the form
    }
    toast.success(`Saved the details of ${secret}`)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PencilIcon data-icon="inline-start" />
        Edit details
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit the details of {secret}</DialogTitle>
            <DialogDescription>
              Its value stays as it is; a new KMS key encrypts the versions stored after it.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="edit-secret-description">Description</FieldLabel>
            <Input
              id="edit-secret-description"
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
          </Field>
          <KmsKeyField instance={instance} value={kmsKeyId} onChange={setKmsKeyId} />
          {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
