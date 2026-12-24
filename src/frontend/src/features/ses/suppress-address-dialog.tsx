import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { type SesSuppressionReason, sesSuppressionReasons } from "@/api/ses/client"
import { usePutSesSuppressedDestination } from "@/api/ses/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"

/** How the form names each suppression reason. */
const reasonLabels: Record<SesSuppressionReason, string> = {
  BOUNCE: "Bounce",
  COMPLAINT: "Complaint",
}

/** Adds an address to the account's suppression list, so SES won't send to it. */
export function SuppressAddressDialog({ where }: { where: RegionParams }) {
  const [email, setEmail] = useState("")
  const [reason, setReason] = useState<SesSuppressionReason>("BOUNCE")
  const put = usePutSesSuppressedDestination(where)

  const dialog = useFormDialog({
    mutation: put,
    onClose: () => {
      setEmail("")
      setReason("BOUNCE")
    },
  })

  async function save() {
    await put.mutateAsync({ email: email.trim(), reason })
    toast.success(`Suppressed ${email.trim()}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Suppress address
        </>
      }
      triggerRender={<Button variant="outline" />}
      title="Suppress address"
      description={
        <>
          SES drops email to a suppressed address instead of sending it. In {whereText(where)} only.
        </>
      }
      mutation={put}
      onSubmit={save}
      submitLabel="Suppress"
      pendingLabel="Suppressing…"
      disabled={email.trim() === ""}
    >
      <Field>
        <FieldLabel htmlFor="suppress-email">Email address</FieldLabel>
        <Input
          id="suppress-email"
          type="email"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          required
          value={email}
          onValueChange={(value) => setEmail(value)}
        />
      </Field>
      <Field>
        <FieldLabel>Reason</FieldLabel>
        <Select
          value={reason}
          onValueChange={(next) => setReason((next as SesSuppressionReason | null) ?? "BOUNCE")}
        >
          <SelectTrigger aria-label="Reason" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sesSuppressionReasons.map((r) => (
              <SelectItem key={r} value={r} label={reasonLabels[r]}>
                {reasonLabels[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </FormDialog>
  )
}
