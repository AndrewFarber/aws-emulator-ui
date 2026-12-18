import { PencilIcon, PlusIcon } from "lucide-react"
import { useId, useState } from "react"

import { usePutKvsKey } from "@/api/cloudfront-functions/queries"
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * Adds a key, or (given an existing one) changes its value. Each save reads
 * the store's current version first, as every write must name it.
 */
export function KeyDialog({
  instance,
  arn,
  existing,
}: {
  instance: string
  arn: string
  /** The key to edit; leave it out to add one. */
  existing?: { key: string; value: string }
}) {
  const keyId = useId()
  const valueId = useId()
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState("")
  const [value, setValue] = useState("")
  const put = usePutKvsKey(instance, arn)

  function onOpenChange(next: boolean) {
    if (!next && put.isPending) return
    setOpen(next)
    if (next) {
      setKey(existing?.key ?? "")
      setValue(existing?.value ?? "")
    } else {
      put.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await put.mutateAsync({ key, value })
    } catch {
      return // shown under the form
    }
    toast.success(existing ? `Saved key "${key}"` : `Added key "${key}"`)
    onOpenChange(false)
  }

  const trigger = existing ? (
    <Button variant="ghost" size="icon-sm" aria-label={`Edit key "${existing.key}"`} />
  ) : (
    <Button />
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger}>
        {existing ? (
          <PencilIcon />
        ) : (
          <>
            <PlusIcon data-icon="inline-start" />
            Add key
          </>
        )}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{existing ? `Edit key "${existing.key}"` : "Add key"}</DialogTitle>
            <DialogDescription>
              In {instance} only; nothing reaches real AWS. A key that already exists gets the new
              value.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={keyId}>Key</FieldLabel>
            <Input
              id={keyId}
              autoFocus={!existing}
              autoComplete="off"
              spellCheck={false}
              required
              readOnly={existing !== undefined}
              value={key}
              onValueChange={(next) => setKey(next)}
            />
          </Field>
          <Field data-invalid={put.isError || undefined}>
            <FieldLabel htmlFor={valueId}>Value</FieldLabel>
            <Textarea
              id={valueId}
              autoFocus={existing !== undefined}
              spellCheck={false}
              required
              className="min-h-20 font-mono text-xs"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-invalid={put.isError || undefined}
            />
            {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={!key || !value || put.isPending}>
              {put.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
