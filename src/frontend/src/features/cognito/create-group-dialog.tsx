import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreatePoolGroup } from "@/api/cognito/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"

/** Creates a group in a user pool. */
export function CreateGroupDialog({ where, pool }: { where: RegionParams; pool: string }) {
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const create = useCreatePoolGroup(where, pool)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setDescription("")
    },
  })

  async function save() {
    await create.mutateAsync({ name: name.trim(), description: description.trim() })
    toast.success(`Created group "${name.trim()}"`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create group
        </>
      }
      title="Create group"
      description={<>In {whereText(where)} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!name.trim()}
    >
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
    </FormDialog>
  )
}
