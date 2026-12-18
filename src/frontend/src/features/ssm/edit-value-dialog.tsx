import { PencilIcon } from "lucide-react"
import { useState } from "react"

import type { ParameterType } from "@/api/ssm/client"
import { usePutParameterValue } from "@/api/ssm/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * Writes a new version of a parameter, keeping its type. The value starts
 * empty: a SecureString's would need decrypting, and the others are shown
 * beside it.
 */
export function EditValueDialog({
  instance,
  name,
  type,
}: {
  instance: string
  name: string
  type: ParameterType
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState("")
  const put = usePutParameterValue(instance, name, type)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setValue("")
      put.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let version: number
    try {
      version = (await put.mutateAsync(value)).Version
    } catch {
      return // shown under the field
    }
    toast.success(`Saved version ${version} of ${name}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PencilIcon data-icon="inline-start" />
        Edit value
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit {name}</DialogTitle>
            <DialogDescription>
              Saves a new version, still a {type}. In {instance} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={put.isError || undefined}>
            <FieldLabel htmlFor="parameter-new-value">New value</FieldLabel>
            <Textarea
              id="parameter-new-value"
              autoFocus
              required
              spellCheck={false}
              className="min-h-24 font-mono text-xs"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-invalid={put.isError || undefined}
            />
            {type === "StringList" && (
              <FieldDescription>Separate the values with commas.</FieldDescription>
            )}
            {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={!value || put.isPending}>
              {put.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
