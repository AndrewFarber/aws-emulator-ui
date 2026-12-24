import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateIamUser } from "@/api/iam/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"

/** Creates a user, then opens it. */
export function CreateUserDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (user: string) => void
}) {
  const [name, setName] = useState("")
  const [path, setPath] = useState("")
  const create = useCreateIamUser(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setPath("")
    },
  })

  const user = name.trim()

  async function save() {
    await create.mutateAsync({ name: user, path: path.trim() || undefined })
    toast.success(`Created user ${user}`)
    onCreated(user)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create user
        </>
      }
      title="Create user"
      description={<>In {whereText(where, "iam")} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!user}
    >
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
    </FormDialog>
  )
}
