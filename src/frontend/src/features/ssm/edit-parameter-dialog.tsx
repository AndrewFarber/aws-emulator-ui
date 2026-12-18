import { PencilIcon } from "lucide-react"
import { useState } from "react"

import { type ParameterSummary, type ParameterType, parameterTypes } from "@/api/ssm/client"
import { useDecryptedValue, useOverwriteParameter } from "@/api/ssm/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { typeDescriptions } from "./create-parameter-dialog"
import { KmsKeySelect } from "./kms-key-select"
import { keyChoice, keyIdOf } from "./values"

/**
 * Writes a new version of a parameter (PutParameter with Overwrite), starting
 * from its current value, type and description. A SecureString's value is
 * decrypted only while the dialog is open. value is the current value, or
 * undefined for a SecureString.
 */
export function EditParameterDialog({
  instance,
  parameter,
  value,
}: {
  instance: string
  parameter: ParameterSummary
  value: string | undefined
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PencilIcon data-icon="inline-start" />
        Edit
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {/* Mounted only while open, so every opening starts from the current version. */}
        {open && (
          <CurrentValue
            instance={instance}
            parameter={parameter}
            value={value}
            onDone={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The edit form, once a SecureString's current value is decrypted. */
function CurrentValue({
  instance,
  parameter,
  value,
  onDone,
}: {
  instance: string
  parameter: ParameterSummary
  value: string | undefined
  onDone: () => void
}) {
  const decrypt = value === undefined
  const decrypted = useDecryptedValue(instance, parameter.name, decrypt)
  if (decrypt && decrypted.isPending) return <Skeleton className="h-64" />
  if (decrypt && decrypted.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't decrypt {parameter.name} to edit it</AlertTitle>
        <AlertDescription>{errorMessage(decrypted.error)}</AlertDescription>
      </Alert>
    )
  }
  return (
    <EditForm
      instance={instance}
      parameter={parameter}
      current={value ?? decrypted.data ?? ""}
      onDone={onDone}
    />
  )
}

function EditForm({
  instance,
  parameter,
  current,
  onDone,
}: {
  instance: string
  parameter: ParameterSummary
  current: string
  onDone: () => void
}) {
  const [value, setValue] = useState(current)
  const [type, setType] = useState<ParameterType>(parameter.type)
  const [key, setKey] = useState(keyChoice(parameter.keyId))
  const [description, setDescription] = useState(parameter.description)
  const overwrite = useOverwriteParameter(instance)
  const name = parameter.name

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let version: number
    try {
      version = await overwrite.mutateAsync({
        name,
        type,
        value,
        description: description.trim() || undefined,
        keyId: type === "SecureString" ? keyIdOf(key) : undefined,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Saved version ${version} of ${name}`)
    onDone()
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Edit {name}</DialogTitle>
        <DialogDescription>
          Saves version {parameter.version + 1}; the history keeps this one. In {instance} only;
          nothing reaches real AWS.
        </DialogDescription>
      </DialogHeader>
      <Field data-invalid={overwrite.isError || undefined}>
        <FieldLabel htmlFor="parameter-new-value">Value</FieldLabel>
        <Textarea
          id="parameter-new-value"
          autoFocus
          required
          spellCheck={false}
          className="min-h-24 font-mono text-xs"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={overwrite.isError || undefined}
        />
        {type === "StringList" && (
          <FieldDescription>Separate the values with commas.</FieldDescription>
        )}
        {parameter.allowedPattern && (
          <FieldDescription>
            Must match <code>{parameter.allowedPattern}</code>.
          </FieldDescription>
        )}
      </Field>
      <Field>
        <FieldLabel>Type</FieldLabel>
        <Select
          value={type}
          onValueChange={(next) => setType((next as ParameterType | null) ?? parameter.type)}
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
      {type === "SecureString" && (
        <Field>
          <FieldLabel>KMS key</FieldLabel>
          <KmsKeySelect instance={instance} value={key} onChange={setKey} />
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="parameter-new-description">Description</FieldLabel>
        <Input
          id="parameter-new-description"
          autoComplete="off"
          value={description}
          onValueChange={(next) => setDescription(next)}
        />
        <FieldDescription>Left empty, SSM may keep the description it has.</FieldDescription>
      </Field>
      {overwrite.isError && <FieldError>{errorMessage(overwrite.error)}</FieldError>}
      <DialogFooter>
        <Button type="submit" disabled={!value || overwrite.isPending}>
          {overwrite.isPending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  )
}
