import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateRole, useIamAccountId } from "@/api/iam/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"
import { policyDocumentProblem, serviceTrustPolicy, trustedServices } from "../../api/iam/policies"
import { PolicyDocumentField } from "./policy-document-field"
import { TrustPresets } from "./trust-presets"

const defaultTrustPolicy = serviceTrustPolicy(trustedServices[0])

/** Creates a role with a trust policy, then opens it. */
export function CreateRoleDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (role: string) => void
}) {
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [trustPolicy, setTrustPolicy] = useState(defaultTrustPolicy)
  const account = useIamAccountId(where)
  const create = useCreateRole(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setDescription("")
      setTrustPolicy(defaultTrustPolicy)
    },
  })

  const role = name.trim()
  const problem = policyDocumentProblem(trustPolicy)

  async function save() {
    await create.mutateAsync({
      name: role,
      description: description.trim() || undefined,
      trustPolicy,
    })
    toast.success(`Created role ${role}`)
    onCreated(role)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create role
        </>
      }
      title="Create role"
      description={<>In {whereText(where, "iam")} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!role || problem !== undefined}
      contentClassName="sm:max-w-xl"
    >
      <Field>
        <FieldLabel htmlFor="role-name">Role name</FieldLabel>
        <Input
          id="role-name"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          required
          value={name}
          onValueChange={(value) => setName(value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="role-description">Description (optional)</FieldLabel>
        <Input
          id="role-description"
          autoComplete="off"
          value={description}
          onValueChange={(value) => setDescription(value)}
        />
      </Field>
      <TrustPresets account={account.data} onPick={setTrustPolicy} />
      <PolicyDocumentField
        id="role-trust-policy"
        label="Trust policy"
        description="Who may assume the role. A preset above fills it in."
        value={trustPolicy}
        onChange={setTrustPolicy}
      />
    </FormDialog>
  )
}
