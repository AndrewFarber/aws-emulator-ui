import { ImportIcon } from "lucide-react"
import { useId, useState } from "react"

import type { KvsKey } from "@/api/cloudfront-functions/client"
import { useUpdateKvsKeys } from "@/api/cloudfront-functions/queries"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { changesOf, keysMissingFrom, maxKeysPerChange, parseKeys } from "./kvs-data"

/** One key per line, as keys to delete. */
function parseDeletes(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
}

/**
 * Imports keys pasted in AWS's import format or as key=value lines, and
 * deletes keys: those listed, or every key the import doesn't name. Applied in
 * UpdateKeys changes of at most 50 keys.
 */
export function ImportKeysDialog({
  instance,
  arn,
  current,
}: {
  instance: string
  arn: string
  /** The store's keys now, for "replace every key". */
  current: KvsKey[]
}) {
  const keysId = useId()
  const deletesId = useId()
  const [open, setOpen] = useState(false)
  const [keysText, setKeysText] = useState("")
  const [deletesText, setDeletesText] = useState("")
  const [replace, setReplace] = useState(false)
  const update = useUpdateKvsKeys(instance, arn)

  function onOpenChange(next: boolean) {
    if (!next && update.isPending) return
    setOpen(next)
    if (!next) {
      setKeysText("")
      setDeletesText("")
      setReplace(false)
      update.reset()
    }
  }

  const parsed = keysText.trim() === "" ? { keys: [] } : parseKeys(keysText)
  const puts = parsed.keys
  const deletes = replace ? keysMissingFrom(current, puts) : parseDeletes(deletesText)
  const changes = changesOf(puts, deletes).length
  const ready = puts.length + deletes.length > 0 && parsed.problem === undefined

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await update.mutateAsync({ puts, deletes })
    } catch {
      return // shown under the form
    }
    toast.success(`Put ${puts.length} and deleted ${deletes.length} keys`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <ImportIcon data-icon="inline-start" />
        Import
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Import keys</DialogTitle>
            <DialogDescription>
              Puts and deletes keys with UpdateKeys, {maxKeysPerChange} keys a change. In {instance}{" "}
              only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={parsed.problem ? true : undefined}>
            <FieldLabel htmlFor={keysId}>Keys to put</FieldLabel>
            <Textarea
              id={keysId}
              spellCheck={false}
              className="min-h-32 font-mono text-xs"
              placeholder={
                '{"data": [{"key": "greeting", "value": "hello"}]}\nor greeting=hello lines'
              }
              value={keysText}
              onChange={(e) => setKeysText(e.target.value)}
              aria-invalid={parsed.problem ? true : undefined}
            />
            <FieldDescription>
              {parsed.problem ??
                "AWS's import format (what Export copies, and the CDK's ImportSource reads), or one key=value per line."}
            </FieldDescription>
          </Field>
          <Label>
            <Checkbox checked={replace} onCheckedChange={(next) => setReplace(next === true)} />
            Replace every key: delete the keys the import doesn&apos;t name
          </Label>
          {!replace && (
            <Field>
              <FieldLabel htmlFor={deletesId}>Keys to delete</FieldLabel>
              <Textarea
                id={deletesId}
                spellCheck={false}
                className="min-h-16 font-mono text-xs"
                value={deletesText}
                onChange={(e) => setDeletesText(e.target.value)}
              />
              <FieldDescription>One key per line.</FieldDescription>
            </Field>
          )}
          {ready && (
            <p className="text-sm text-muted-foreground">
              Puts {puts.length} and deletes {deletes.length} keys in {changes}{" "}
              {changes === 1 ? "change" : "changes"}
              {changes > 1 ? "; each is all or nothing, the whole isn't." : "."}
            </p>
          )}
          {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || update.isPending}>
              {update.isPending ? "Applying…" : "Apply"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
