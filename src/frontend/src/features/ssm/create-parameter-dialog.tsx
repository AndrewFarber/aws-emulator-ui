import { CopyPlusIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import { type ParameterSummary, type ParameterType, parameterTypes } from "@/api/ssm/client"
import { useCreateParameter, useDecryptedValue } from "@/api/ssm/queries"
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
// S3's editor for keys and values; a follow-up moves it to components/ for both.
import { type Pair, pairsProblem } from "@/features/s3/objects"
import { PairsEditor } from "@/features/s3/pairs-editor"
import { errorMessage } from "@/lib/format"
import { KmsKeySelect } from "./kms-key-select"
import { rootPath } from "./paths"
import { keyChoice, keyIdOf } from "./values"

/** What each type holds, beside its name in the select. */
export const typeDescriptions: Record<ParameterType, string> = {
  String: "Any text",
  StringList: "Values separated by commas",
  SecureString: "Text encrypted with KMS",
}

/** The parameter a duplicate starts from, with its value unless it is a SecureString's. */
export type DuplicateSource = { parameter: ParameterSummary; value?: string }

/**
 * Creates a parameter, its name starting with the open path (the root when
 * none is given). Given a source,
 * it is Duplicate: the form starts as a copy of that parameter (a
 * SecureString's value decrypted while the dialog is open). SSM refuses a name
 * that already exists; the error shows here.
 */
export function CreateParameterDialog({
  instance,
  path,
  source,
  onCreated,
}: {
  instance: string
  path?: string
  source?: DuplicateSource
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {source ? (
        <DialogTrigger render={<Button variant="outline" size="sm" />}>
          <CopyPlusIcon data-icon="inline-start" />
          Duplicate
        </DialogTrigger>
      ) : (
        <DialogTrigger render={<Button />}>
          <PlusIcon data-icon="inline-start" />
          Create parameter
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-lg">
        {/* Mounted only while open, so every opening starts the form afresh. */}
        {open && source && (
          <DuplicateForm
            instance={instance}
            source={source}
            onDone={(name) => {
              setOpen(false)
              onCreated(name)
            }}
          />
        )}
        {open && !source && (
          <CreateForm
            instance={instance}
            start={{
              name: path ?? rootPath,
              type: "String",
              value: "",
              description: "",
              keyId: "",
            }}
            onDone={(name) => {
              setOpen(false)
              onCreated(name)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The form a duplicate starts with, once a SecureString's value is decrypted. */
function DuplicateForm({
  instance,
  source,
  onDone,
}: {
  instance: string
  source: DuplicateSource
  onDone: (name: string) => void
}) {
  const p = source.parameter
  const decrypt = source.value === undefined
  const decrypted = useDecryptedValue(instance, p.name, decrypt)
  if (decrypt && decrypted.isPending) return <Skeleton className="h-64" />
  if (decrypt && decrypted.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't decrypt {p.name} to copy it</AlertTitle>
        <AlertDescription>{errorMessage(decrypted.error)}</AlertDescription>
      </Alert>
    )
  }
  return (
    <CreateForm
      instance={instance}
      start={{
        name: `${p.name}-copy`,
        type: p.type,
        value: source.value ?? decrypted.data ?? "",
        description: p.description,
        keyId: p.keyId,
        allowedPattern: p.allowedPattern,
      }}
      duplicateOf={p.name}
      onDone={onDone}
    />
  )
}

type Start = {
  name: string
  type: ParameterType
  value: string
  description: string
  keyId: string
  allowedPattern?: string
}

function CreateForm({
  instance,
  start,
  duplicateOf,
  onDone,
}: {
  instance: string
  start: Start
  duplicateOf?: string
  onDone: (name: string) => void
}) {
  const [name, setName] = useState(start.name)
  const [type, setType] = useState<ParameterType>(start.type)
  const [key, setKey] = useState(keyChoice(start.keyId))
  const [value, setValue] = useState(start.value)
  const [description, setDescription] = useState(start.description)
  const [allowedPattern, setAllowedPattern] = useState(start.allowedPattern ?? "")
  const [tags, setTags] = useState<Pair[]>([])
  const create = useCreateParameter(instance)
  const tagsProblem = pairsProblem(tags)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const parameter = name.trim()
    try {
      await create.mutateAsync({
        name: parameter,
        type,
        value,
        description: description.trim() || undefined,
        keyId: type === "SecureString" ? keyIdOf(key) : undefined,
        allowedPattern: allowedPattern || undefined,
        tags: tags.map((t) => ({ key: t.key.trim(), value: t.value })),
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created parameter ${parameter}`)
    onDone(parameter)
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{duplicateOf ? `Duplicate ${duplicateOf}` : "Create parameter"}</DialogTitle>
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
      {type === "SecureString" && (
        <Field>
          <FieldLabel>KMS key</FieldLabel>
          <KmsKeySelect instance={instance} value={key} onChange={setKey} />
          <FieldDescription>Create a key in the KMS console to pick it here.</FieldDescription>
        </Field>
      )}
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
      <Field>
        <FieldLabel htmlFor="parameter-pattern">Allowed pattern (optional)</FieldLabel>
        <Input
          id="parameter-pattern"
          autoComplete="off"
          spellCheck={false}
          className="font-mono text-xs"
          placeholder="^\d{1,5}$"
          value={allowedPattern}
          onValueChange={(next) => setAllowedPattern(next)}
        />
        <FieldDescription>A regular expression every value must match.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Tags (optional)</FieldLabel>
        <PairsEditor pairs={tags} onChange={setTags} what="tag" />
        {tagsProblem && <FieldError>{tagsProblem}</FieldError>}
      </Field>
      {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
      <DialogFooter>
        <Button
          type="submit"
          disabled={!name.trim() || !value || tagsProblem !== undefined || create.isPending}
        >
          {create.isPending ? "Creating…" : "Create"}
        </Button>
      </DialogFooter>
    </form>
  )
}
