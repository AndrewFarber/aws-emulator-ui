import { PencilIcon } from "lucide-react"
import { useState } from "react"
import type { SecretDetails } from "@/api/secretsmanager/client"
import { useUpdateSecretDetails } from "@/api/secretsmanager/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { KmsKeyField } from "./kms-key-field"

/** The default key's alias, which UpdateSecret takes to go back to it. */
const defaultKeyAlias = "alias/aws/secretsmanager"

/**
 * Changes a secret's description and KMS key (UpdateSecret, with no value,
 * so no new version). A new key encrypts the versions written after it.
 */
export function EditDetailsDialog({
  where,
  secret,
  details,
}: {
  where: RegionParams
  secret: string
  details: SecretDetails
}) {
  // The default key, by its alias or not at all, is the field's "".
  const savedKey = details.kmsKeyId === defaultKeyAlias ? "" : (details.kmsKeyId ?? "")
  const [description, setDescription] = useState(details.description ?? "")
  const [kmsKeyId, setKmsKeyId] = useState(savedKey)
  const update = useUpdateSecretDetails(where, secret)

  const dialog = useFormDialog({
    mutation: update,
    onOpen: () => {
      // Start from what the secret has now.
      setDescription(details.description ?? "")
      setKmsKeyId(savedKey)
    },
  })

  // Send a key only when it changed; "" is the default key, named by its alias.
  const keyChanged = kmsKeyId !== savedKey
  const newKey = kmsKeyId === "" ? defaultKeyAlias : kmsKeyId

  async function save() {
    await update.mutateAsync({ description, ...(keyChanged ? { kmsKeyId: newKey } : {}) })
    toast.success(`Saved the details of ${secret}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PencilIcon data-icon="inline-start" />
          Edit details
        </>
      }
      triggerRender={<Button variant="outline" size="sm" />}
      title={<>Edit the details of {secret}</>}
      description="Its value stays as it is; a new KMS key encrypts the versions stored after it."
      mutation={update}
      onSubmit={save}
      submitLabel="Save"
      pendingLabel="Saving…"
    >
      <Field>
        <FieldLabel htmlFor="edit-secret-description">Description</FieldLabel>
        <Input
          id="edit-secret-description"
          autoComplete="off"
          value={description}
          onValueChange={(value) => setDescription(value)}
        />
      </Field>
      <KmsKeyField where={where} value={kmsKeyId} onChange={setKmsKeyId} />
    </FormDialog>
  )
}
