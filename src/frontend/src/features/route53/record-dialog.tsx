import { PencilIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import {
  absoluteRecordName,
  decodeDnsName,
  quoteTxtValue,
  type RecordType,
  type ResourceRecord,
  recordTypes,
} from "@/api/route53/client"
import { useUpsertRecord } from "@/api/route53/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** A sample value for each type, as the values field's placeholder. */
const sampleValues: Record<RecordType, string> = {
  A: "192.0.2.1",
  AAAA: "2001:db8::1",
  CNAME: "target.example.com",
  TXT: "v=spf1 -all",
  MX: "10 mail.example.com",
  NS: "ns1.example.com",
  SRV: "10 5 443 host.example.com",
  CAA: '0 issue "amazon.com"',
  PTR: "host.example.com",
}

/** The TTL a new record starts with, in seconds. */
const defaultTtl = 300

/** Whether the record form can edit a record: a plain one of a type it offers. */
export function isEditable(record: ResourceRecord): boolean {
  const offered = (recordTypes as readonly string[]).includes(record.type)
  return offered && !record.alias && !record.setIdentifier
}

/** The values typed one per line, without blank lines; TXT values get their quotes. */
function parseValues(text: string, type: RecordType): string[] {
  const lines = text.split("\n").map((line) => line.trim())
  const values = lines.filter((line) => line !== "")
  return type === "TXT" ? values.map(quoteTxtValue) : values
}

/**
 * Creates a record, or with record set, edits that one. Both write with
 * UPSERT, so a new record with the name and type of an existing one replaces
 * it. An edit keeps the name and type: changing either would leave the old
 * record behind.
 */
export function RecordDialog({
  instance,
  zone,
  zoneName,
  record,
}: {
  instance: string
  zone: string
  zoneName: string
  record?: ResourceRecord
}) {
  const editing = record !== undefined
  const shownName = record ? decodeDnsName(record.name) : ""
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(shownName)
  const [type, setType] = useState<RecordType>((record?.type as RecordType) ?? "A")
  const [ttl, setTtl] = useState(String(record?.ttl ?? defaultTtl))
  const [values, setValues] = useState(record?.values.join("\n") ?? "")
  const upsert = useUpsertRecord(instance, zone)

  // Each opening starts from the record as it is now, which an earlier save may have changed.
  function onOpenChange(next: boolean) {
    if (!next && upsert.isPending) return
    setOpen(next)
    if (next) {
      setName(shownName)
      setType((record?.type as RecordType) ?? "A")
      setTtl(String(record?.ttl ?? defaultTtl))
      setValues(record?.values.join("\n") ?? "")
      upsert.reset()
    }
  }

  const parsedValues = parseValues(values, type)
  const ttlSeconds = Number(ttl)
  const ttlValid = ttl.trim() !== "" && Number.isInteger(ttlSeconds) && ttlSeconds >= 0
  const fullName = absoluteRecordName(name, zoneName)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await upsert.mutateAsync({ name: fullName, type, ttl: ttlSeconds, values: parsedValues })
    } catch {
      return // shown under the form
    }
    toast.success(editing ? `Saved ${type} record ${fullName}` : `Added ${type} record ${fullName}`)
    onOpenChange(false)
  }

  const trigger = editing ? (
    <DialogTrigger
      render={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Edit ${record.type} record ${shownName}`}
        />
      }
    >
      <PencilIcon />
    </DialogTrigger>
  ) : (
    <DialogTrigger render={<Button />}>
      <PlusIcon data-icon="inline-start" />
      Add record
    </DialogTrigger>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger}
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${type} record` : "Add record"}</DialogTitle>
            <DialogDescription>
              In {instance} only; nothing reaches real AWS. A record with the same name and type is
              replaced.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="record-name">Record name</FieldLabel>
            {editing ? (
              <Input id="record-name" disabled value={shownName} />
            ) : (
              <div className="flex items-center gap-2">
                <Input
                  id="record-name"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="www"
                  value={name}
                  onValueChange={(next) => setName(next)}
                />
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  .{zoneName}
                </span>
              </div>
            )}
            {!editing && (
              <FieldDescription>
                Leave it empty for the zone itself. A full name ending in {zoneName} works too.
                Writes {fullName}.
              </FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel>Type</FieldLabel>
            <Select
              value={type}
              disabled={editing}
              onValueChange={(next) => setType((next as RecordType | null) ?? "A")}
            >
              <SelectTrigger aria-label="Type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {recordTypes.map((t) => (
                  <SelectItem key={t} value={t} label={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="record-ttl">TTL (seconds)</FieldLabel>
            <Input
              id="record-ttl"
              type="number"
              min={0}
              required
              className="w-32"
              value={ttl}
              onValueChange={(next) => setTtl(next)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="record-values">Values</FieldLabel>
            <Textarea
              id="record-values"
              required
              spellCheck={false}
              className="min-h-24 font-mono text-xs"
              placeholder={sampleValues[type]}
              value={values}
              onChange={(e) => setValues(e.target.value)}
            />
            <FieldDescription>
              One per line.
              {type === "TXT" && " Each is put in quotes unless it already starts with one."}
            </FieldDescription>
          </Field>
          {upsert.isError && <FieldError>{errorMessage(upsert.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              disabled={parsedValues.length === 0 || !ttlValid || upsert.isPending}
            >
              {upsert.isPending ? "Saving…" : "Save record"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
