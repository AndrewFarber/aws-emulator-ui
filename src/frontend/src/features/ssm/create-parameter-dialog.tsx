import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { type ParameterType, parameterTypes } from "@/api/ssm/client"
import { useCreateParameter } from "@/api/ssm/queries"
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

/** What each type holds, beside its name in the select. */
const typeDescriptions: Record<ParameterType, string> = {
  String: "Any text",
  StringList: "Values separated by commas",
  SecureString: "Text encrypted with KMS",
}

/** Creates a parameter. SSM refuses a name that already exists; the error shows here. */
export function CreateParameterDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [type, setType] = useState<ParameterType>("String")
  const [value, setValue] = useState("")
  const [description, setDescription] = useState("")
  const create = useCreateParameter(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setType("String")
      setValue("")
      setDescription("")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const parameter = name.trim()
    try {
      await create.mutateAsync({
        name: parameter,
        type,
        value,
        description: description.trim() || undefined,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created parameter ${parameter}`)
    onOpenChange(false)
    onCreated(parameter)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create parameter
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create parameter</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="parameter-name">Name</FieldLabel>
            <Input
              id="parameter-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="/app/db/host"
              value={name}
              onValueChange={(next) => setName(next)}
            />
            <FieldDescription>
              A path starting with /, such as /app/db/host, or a plain name with no /.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Type</FieldLabel>
            <Select
              value={type}
              onValueChange={(next) => setType((next as ParameterType | null) ?? "String")}
            >
              <SelectTrigger aria-label="Type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {parameterTypes.map((t) => (
                  <SelectItem key={t} value={t} label={t}>
                    {t}
                    <span className="text-muted-foreground">{typeDescriptions[t]}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="parameter-value">Value</FieldLabel>
            <Textarea
              id="parameter-value"
              required
              spellCheck={false}
              className="min-h-24 font-mono text-xs"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            {type === "StringList" && (
              <FieldDescription>Separate the values with commas: a,b,c.</FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor="parameter-description">Description (optional)</FieldLabel>
            <Input
              id="parameter-description"
              autoComplete="off"
              value={description}
              onValueChange={(next) => setDescription(next)}
            />
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || !value || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
