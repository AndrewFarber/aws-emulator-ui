import { ListChecksIcon } from "lucide-react"
import { useId, useState } from "react"

import type { KvsKey } from "@/api/cloudfront-functions/client"
import { useUpdateKvsKeys } from "@/api/cloudfront-functions/queries"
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

/** "key=value" lines as keys to put; lines without "=" are skipped. */
function parsePuts(text: string): KvsKey[] {
  const puts: KvsKey[] = []
  for (const line of text.split("\n")) {
    const equals = line.indexOf("=")
    if (equals <= 0) continue
    puts.push({ key: line.slice(0, equals).trim(), value: line.slice(equals + 1).trim() })
  }
  return puts
}

/** One key per line, as keys to delete. */
function parseDeletes(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
}

/** Puts and deletes several keys in one UpdateKeys change. */
export function BulkEditDialog({ instance, arn }: { instance: string; arn: string }) {
  const putsId = useId()
  const deletesId = useId()
  const [open, setOpen] = useState(false)
  const [putsText, setPutsText] = useState("")
  const [deletesText, setDeletesText] = useState("")
  const update = useUpdateKvsKeys(instance, arn)

  function onOpenChange(next: boolean) {
    if (!next && update.isPending) return
    setOpen(next)
    if (!next) {
      setPutsText("")
      setDeletesText("")
      update.reset()
    }
  }

  const puts = parsePuts(putsText)
  const deletes = parseDeletes(deletesText)
  const ready = puts.length + deletes.length > 0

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
        <ListChecksIcon data-icon="inline-start" />
        Bulk edit
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Bulk edit keys</DialogTitle>
            <DialogDescription>
              Puts and deletes keys in one change (UpdateKeys). In {instance} only; nothing reaches
              real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={putsId}>Keys to put</FieldLabel>
            <Textarea
              id={putsId}
              spellCheck={false}
              className="min-h-24 font-mono text-xs"
              placeholder={"greeting=hello\ncolor=blue"}
              value={putsText}
              onChange={(e) => setPutsText(e.target.value)}
            />
            <FieldDescription>One key=value per line.</FieldDescription>
          </Field>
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
