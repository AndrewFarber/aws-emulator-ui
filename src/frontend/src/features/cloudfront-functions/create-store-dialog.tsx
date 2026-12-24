import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateKeyValueStore } from "@/api/cloudfront-functions/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"
import { parseKeys } from "../../api/cloudfront-functions/kvs-data"

/** A store name CloudFront accepts: 1 to 64 letters, numbers, hyphens and underscores. */
const namePattern = /^[a-zA-Z0-9_-]{1,64}$/

/**
 * Creates a key value store, optionally with its first keys (pasted, since the
 * release can't import from S3); the list shows it PROVISIONING until it's READY.
 */
export function CreateStoreDialog({ where }: { where: RegionParams }) {
  const [name, setName] = useState("")
  const [comment, setComment] = useState("")
  const [keysText, setKeysText] = useState("")
  const create = useCreateKeyValueStore(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setComment("")
      setKeysText("")
    },
    holdWhilePending: true,
  })

  const nameValid = namePattern.test(name.trim())
  const firstKeys = keysText.trim() === "" ? { keys: [] } : parseKeys(keysText)

  async function save() {
    const storeName = name.trim()
    await create.mutateAsync({ name: storeName, comment: comment.trim(), keys: firstKeys.keys })
    toast.success(`Created key value store "${storeName}"`)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create key value store
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={dialog.submit(save)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create key value store</DialogTitle>
            <DialogDescription>
              Keys a CloudFront function reads at the edge. In {whereText(where, "cloudfront")}{" "}
              only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={(name !== "" && !nameValid) || undefined}>
            <FieldLabel htmlFor="kvs-name">Name</FieldLabel>
            <Input
              id="kvs-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
              aria-invalid={(name !== "" && !nameValid) || undefined}
            />
            <FieldDescription>
              Up to 64 characters: letters, numbers, hyphens and underscores.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="kvs-comment">Comment</FieldLabel>
            <Input
              id="kvs-comment"
              autoComplete="off"
              value={comment}
              onValueChange={(value) => setComment(value)}
            />
          </Field>
          <Field data-invalid={firstKeys.problem ? true : undefined}>
            <FieldLabel htmlFor="kvs-first-keys">First keys (optional)</FieldLabel>
            <Textarea
              id="kvs-first-keys"
              spellCheck={false}
              className="min-h-20 font-mono text-xs"
              placeholder={
                '{"data": [{"key": "greeting", "value": "hello"}]}\nor greeting=hello lines'
              }
              value={keysText}
              onChange={(e) => setKeysText(e.target.value)}
              aria-invalid={firstKeys.problem ? true : undefined}
            />
            <FieldDescription>
              {firstKeys.problem ??
                (firstKeys.keys.length > 0
                  ? `${firstKeys.keys.length} keys, put once the store is READY.`
                  : "AWS's import format, or one key=value per line.")}
            </FieldDescription>
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              disabled={!nameValid || firstKeys.problem !== undefined || create.isPending}
            >
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
