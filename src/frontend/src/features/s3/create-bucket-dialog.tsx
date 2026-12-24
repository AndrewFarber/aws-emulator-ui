import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateBucket } from "@/api/s3/queries"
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

export function CreateBucketDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (name: string) => void
}) {
  const [name, setName] = useState("")
  const create = useCreateBucket(where)

  const dialog = useFormDialog({ mutation: create, onClose: () => setName("") })

  async function save() {
    const bucket = name.trim()
    await create.mutateAsync(bucket)
    toast.success(`Created bucket "${bucket}"`)
    onCreated(bucket)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create bucket
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={dialog.submit(save)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create bucket</DialogTitle>
            <DialogDescription>
              In {whereText(where)} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={create.isError || undefined}>
            <FieldLabel htmlFor="bucket-name">Bucket name</FieldLabel>
            <Input
              id="bucket-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
              aria-invalid={create.isError || undefined}
            />
            <FieldDescription>
              3–63 characters: lowercase letters, numbers, dots and hyphens.
            </FieldDescription>
            {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
