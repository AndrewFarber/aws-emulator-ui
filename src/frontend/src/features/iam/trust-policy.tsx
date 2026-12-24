import { PencilIcon } from "lucide-react"
import { useState } from "react"
import { useIamAccountId, useUpdateTrustPolicy } from "@/api/iam/queries"
import type { RegionParams } from "@/api/types"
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
import { FieldError } from "@/components/ui/field"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { policyDocumentProblem } from "../../api/iam/policies"
import { PolicyDocumentField, PolicyDocumentView } from "./policy-document-field"
import { TrustPresets } from "./trust-presets"

/** A role's trust policy: who may assume it. It can be replaced. */
export function TrustPolicy({
  where,
  role,
  trustPolicy,
}: {
  where: RegionParams
  role: string
  trustPolicy: string
}) {
  return (
    <section aria-labelledby="trust-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="trust-title" className="font-heading font-medium">
          Trust policy
        </h2>
        <EditTrustPolicyDialog where={where} role={role} trustPolicy={trustPolicy} />
      </div>
      <PolicyDocumentView document={trustPolicy} />
    </section>
  )
}

function EditTrustPolicyDialog({
  where,
  role,
  trustPolicy,
}: {
  where: RegionParams
  role: string
  trustPolicy: string
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(trustPolicy)
  const account = useIamAccountId(where)
  const update = useUpdateTrustPolicy(where, role)
  const problem = policyDocumentProblem(draft)

  function onOpenChange(next: boolean) {
    setOpen(next)
    // Each opening starts from the role's current trust policy.
    setDraft(trustPolicy)
    update.reset()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await update.mutateAsync(draft)
    } catch {
      return // shown under the form
    }
    toast.success(`Saved the trust policy of role ${role}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <PencilIcon data-icon="inline-start" />
        Edit trust policy
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit trust policy</DialogTitle>
            <DialogDescription>Who may assume role {role}. Saving replaces it.</DialogDescription>
          </DialogHeader>
          <TrustPresets account={account.data} onPick={setDraft} />
          <PolicyDocumentField
            id="edit-trust-policy"
            label="Trust policy"
            value={draft}
            onChange={setDraft}
          />
          {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || update.isPending}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
