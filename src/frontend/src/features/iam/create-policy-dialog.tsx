import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateIamPolicy } from "@/api/iam/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"
import { policyDocumentProblem, starterPolicy } from "../../api/iam/policies"
import { PolicyDocumentField } from "./policy-document-field"

/** Creates a customer managed policy from a JSON document, then opens it. */
export function CreatePolicyDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (policy: string) => void
}) {
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [document, setDocument] = useState(starterPolicy)
  const create = useCreateIamPolicy(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setDescription("")
      setDocument(starterPolicy)
    },
  })

  const policy = name.trim()
  const problem = policyDocumentProblem(document)

  async function save() {
    await create.mutateAsync({
      name: policy,
      description: description.trim() || undefined,
      document,
    })
    toast.success(`Created policy ${policy}`)
    onCreated(policy)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create policy
        </>
      }
      title="Create policy"
      description={<>In {whereText(where, "iam")} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!policy || problem !== undefined}
      contentClassName="sm:max-w-xl"
    >
      <Field>
        <FieldLabel htmlFor="policy-name">Policy name</FieldLabel>
        <Input
          id="policy-name"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          required
          value={name}
          onValueChange={(value) => setName(value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="policy-description">Description (optional)</FieldLabel>
        <Input
          id="policy-description"
          autoComplete="off"
          value={description}
          onValueChange={(value) => setDescription(value)}
        />
      </Field>
      <PolicyDocumentField
        id="policy-document"
        label="Policy document"
        description="Starts as a template that allows reading objects from any S3 bucket."
        value={document}
        onChange={setDocument}
      />
    </FormDialog>
  )
}
