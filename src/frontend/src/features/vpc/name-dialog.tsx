import { PencilIcon } from "lucide-react"
import { useState } from "react"
import type { RegionParams } from "@/api/types"

import { useSetEc2Name } from "@/api/vpc/queries"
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

/** Edits a resource's Name tag; an empty name removes the tag. */
export function NameDialog({
  where,
  resourceId,
  name,
}: {
  where: RegionParams
  /** The ID of the VPC, subnet or other resource. */
  resourceId: string
  name: string
}) {
  const [value, setValue] = useState(name)
  const save = useSetEc2Name(where)

  // Each opening starts from the name as it is now.
  const dialog = useFormDialog({ mutation: save, onOpen: () => setValue(name) })

  async function saveForm() {
    await save.mutateAsync({ resourceId, name: value.trim() })
    toast.success(`Saved the name of ${resourceId}`)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={`Edit name of ${resourceId}`} />}
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={dialog.submit(saveForm)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit name</DialogTitle>
            <DialogDescription>The Name tag of {resourceId}.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="ec2-name">Name</FieldLabel>
            <Input
              id="ec2-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={value}
              onValueChange={(next) => setValue(next)}
            />
            <FieldDescription>Leave it empty to remove the Name tag.</FieldDescription>
          </Field>
          {save.isError && <FieldError>{errorMessage(save.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
