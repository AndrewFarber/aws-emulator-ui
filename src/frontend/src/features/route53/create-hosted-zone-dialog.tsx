import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateHostedZone } from "@/api/route53/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"

/**
 * Creates a public hosted zone. Private zones, which Route 53 associates
 * with a VPC, aren't offered here yet; the generic console creates them.
 */
export function CreateHostedZoneDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (zone: string) => void
}) {
  const [name, setName] = useState("")
  const [comment, setComment] = useState("")
  const create = useCreateHostedZone(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setComment("")
    },
    holdWhilePending: true,
  })

  async function save() {
    const domain = name.trim()
    const zone = await create.mutateAsync({ name: domain, comment: comment.trim() || undefined })
    toast.success(`Created hosted zone ${domain}`)
    onCreated(zone)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create hosted zone
        </>
      }
      title="Create hosted zone"
      description={
        <>
          A public zone, in {whereText(where, "route53")} only; nothing reaches real AWS. A private
          zone, for a VPC, can be created from the generic console.
        </>
      }
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!name.trim()}
    >
      <Field>
        <FieldLabel htmlFor="zone-name">Domain name</FieldLabel>
        <Input
          id="zone-name"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          required
          placeholder="example.com"
          value={name}
          onValueChange={(next) => setName(next)}
        />
        <FieldDescription>Route 53 answers for this name and every name under it.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="zone-comment">Comment (optional)</FieldLabel>
        <Input
          id="zone-comment"
          autoComplete="off"
          value={comment}
          onValueChange={(next) => setComment(next)}
        />
      </Field>
    </FormDialog>
  )
}
