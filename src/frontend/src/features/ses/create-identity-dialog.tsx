import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateSesIdentity } from "@/api/ses/queries"
import type { RegionParams } from "@/api/types"
import { useFormDialog } from "@/components/form-dialog"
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
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"

/** Creates an email identity: an email address, or a domain when there's no "@". */
export function CreateIdentityDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (identity: string) => void
}) {
  const [name, setName] = useState("")
  const create = useCreateSesIdentity(where)

  const dialog = useFormDialog({ mutation: create, onClose: () => setName("") })

  const identity = name.trim()
  const isAddress = identity.includes("@")

  async function save() {
    await create.mutateAsync(identity)
    toast.success(`Created identity "${identity}"`)
    onCreated(identity)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create identity
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={dialog.submit(save)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create identity</DialogTitle>
            <DialogDescription>
              An address or domain SES may send from, in {whereText(where)} only; nothing reaches
              real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={create.isError || undefined}>
            <FieldLabel htmlFor="identity-name">Email address or domain</FieldLabel>
            <Input
              id="identity-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="sender@example.com or example.com"
              value={name}
              onValueChange={(value) => setName(value)}
              aria-invalid={create.isError || undefined}
            />
            <FieldDescription>
              {identity === ""
                ? "An email address verifies one sender; a domain verifies every address in it."
                : isAddress
                  ? "Creates an email address identity."
                  : "Creates a domain identity, with DKIM records to publish."}
            </FieldDescription>
            {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={identity === "" || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
