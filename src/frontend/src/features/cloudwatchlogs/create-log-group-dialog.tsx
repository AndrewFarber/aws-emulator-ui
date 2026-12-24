import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateLogGroup } from "@/api/cloudwatchlogs/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"
import { RetentionSelect } from "./retention-select"

/** Creates a log group, with an optional retention period. */
export function CreateLogGroupDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (name: string) => void
}) {
  const [name, setName] = useState("")
  const [retention, setRetention] = useState<number | undefined>(undefined)
  const create = useCreateLogGroup(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setRetention(undefined)
    },
  })

  async function save() {
    const group = name.trim()
    await create.mutateAsync({ name: group, retention })
    toast.success(`Created log group "${group}"`)
    onCreated(group)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create log group
        </>
      }
      title="Create log group"
      description={<>In {whereText(where)} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!name.trim()}
    >
      <Field data-invalid={create.isError || undefined}>
        <FieldLabel htmlFor="log-group-name">Name</FieldLabel>
        <Input
          id="log-group-name"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          required
          placeholder="/app/web"
          value={name}
          onValueChange={(value) => setName(value)}
          aria-invalid={create.isError || undefined}
        />
        <FieldDescription>
          Up to 512 characters: letters, numbers and _ - / . # (Lambda uses /aws/lambda/name).
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Retention</FieldLabel>
        <RetentionSelect value={retention} onChange={setRetention} className="w-full" />
        <FieldDescription>Events older than this are deleted.</FieldDescription>
      </Field>
    </FormDialog>
  )
}
