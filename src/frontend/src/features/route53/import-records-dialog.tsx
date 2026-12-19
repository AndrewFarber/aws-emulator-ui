import { ImportIcon } from "lucide-react"
import { useState } from "react"

import { useUpsertRecords } from "@/api/route53/queries"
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
import { parseZoneFile } from "./zone-file"

/**
 * Pastes BIND lines, shows the change they make, and applies it in one batch:
 * each record created, or replaced when one of its name and type exists.
 */
export function ImportRecordsDialog({
  instance,
  zone,
  zoneName,
}: {
  instance: string
  zone: string
  zoneName: string
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const upsert = useUpsertRecords(instance, zone)

  function onOpenChange(next: boolean) {
    if (!next && upsert.isPending) return
    setOpen(next)
    if (!next) {
      setText("")
      upsert.reset()
    }
  }

  const parsed = text.trim() === "" ? { records: [] } : parseZoneFile(text, zoneName)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await upsert.mutateAsync(parsed.records)
    } catch {
      return // shown under the form
    }
    toast.success(`Imported ${parsed.records.length} records`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <ImportIcon data-icon="inline-start" />
        Import
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Import records</DialogTitle>
            <DialogDescription>
              BIND lines, as Export BIND copies them, applied in one change: all or nothing.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={parsed.problem ? true : undefined}>
            <FieldLabel htmlFor="route53-import">Records</FieldLabel>
            <Textarea
              id="route53-import"
              spellCheck={false}
              className="min-h-40 font-mono text-xs"
              placeholder={'www 300 IN A 192.0.2.10\n@ IN TXT "v=spf1 -all"'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={parsed.problem ? true : undefined}
            />
            <FieldDescription>
              {parsed.problem ??
                `Names without a final dot are in ${zoneName}; @ is the zone itself. TTL defaults to 300.`}
            </FieldDescription>
          </Field>
          {parsed.records.length > 0 && (
            <section aria-label="Change" className="flex flex-col gap-1 text-sm">
              <h3 className="font-medium">UPSERT {parsed.records.length} records</h3>
              <ul className="max-h-40 overflow-auto font-mono text-xs">
                {parsed.records.map((r) => (
                  <li key={`${r.name} ${r.type}`}>
                    {r.name} {r.ttl} {r.type} {r.values.join(" | ")}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {upsert.isError && <FieldError>{errorMessage(upsert.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              disabled={
                parsed.records.length === 0 || parsed.problem !== undefined || upsert.isPending
              }
            >
              {upsert.isPending ? "Applying…" : "Apply"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
