import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateTable } from "@/api/dynamodb/queries"
import type { KeyAttribute } from "@/api/dynamodb/search"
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
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

const keyTypes = [
  { value: "S", label: "String" },
  { value: "N", label: "Number" },
  { value: "B", label: "Binary" },
] as const

/**
 * Creates a table: its name and key, on demand, optionally with a stream.
 * Indexes and the rest are the generic console's, or a stack's.
 */
export function CreateTableDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [partition, setPartition] = useState<KeyAttribute>({ name: "pk", type: "S" })
  const [sort, setSort] = useState<KeyAttribute>({ name: "", type: "S" })
  const [stream, setStream] = useState(false)
  const create = useCreateTable(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setPartition({ name: "pk", type: "S" })
      setSort({ name: "", type: "S" })
      setStream(false)
      create.reset()
    }
  }

  const sortName = sort.name.trim()
  const sameKey = sortName !== "" && sortName === partition.name.trim()
  const ready = name.trim() !== "" && partition.name.trim() !== "" && !sameKey

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const table = name.trim()
    try {
      await create.mutateAsync({
        name: table,
        partition: { ...partition, name: partition.name.trim() },
        ...(sortName !== "" && { sort: { ...sort, name: sortName } }),
        stream,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created table ${table}`)
    onOpenChange(false)
    onCreated(table)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create table
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create table</DialogTitle>
            <DialogDescription>
              On demand, in {instance} only. A table&apos;s key can&apos;t change later.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={create.isError || undefined}>
            <FieldLabel htmlFor="table-name">Table name</FieldLabel>
            <Input
              id="table-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
            <FieldDescription>
              3 to 255 characters: letters, numbers, underscores, hyphens and dots.
            </FieldDescription>
            {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          </Field>
          <KeyFields
            label="Partition key"
            id="partition-key"
            value={partition}
            onChange={setPartition}
          />
          <KeyFields
            label="Sort key"
            id="sort-key"
            value={sort}
            onChange={setSort}
            description="Optional. Items with one partition key are kept in its order."
            problem={sameKey ? "The sort key needs a name of its own." : undefined}
          />
          <div className="flex items-center gap-3 text-sm">
            <Switch aria-label="Stream" checked={stream} onCheckedChange={setStream} />
            <span>Stream: new and old images of every change, as a Lambda trigger reads them.</span>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!ready || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function KeyFields({
  label,
  id,
  value,
  onChange,
  description,
  problem,
}: {
  label: string
  id: string
  value: KeyAttribute
  onChange: (next: KeyAttribute) => void
  description?: string
  problem?: string
}) {
  return (
    <Field data-invalid={problem ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex gap-2">
        <Input
          id={id}
          autoComplete="off"
          spellCheck={false}
          value={value.name}
          onValueChange={(next) => onChange({ ...value, name: next })}
        />
        <Select
          value={value.type}
          onValueChange={(next) =>
            onChange({ ...value, type: (next as KeyAttribute["type"]) ?? "S" })
          }
        >
          <SelectTrigger aria-label={`${label} type`} className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {keyTypes.map((t) => (
              <SelectItem key={t.value} value={t.value} label={t.label}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {description && <FieldDescription>{description}</FieldDescription>}
      {problem && <FieldError>{problem}</FieldError>}
    </Field>
  )
}
