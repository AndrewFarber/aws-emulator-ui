import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { type KeySpec, type KeyUsage, keyUsagesBySpec } from "@/api/kms/client"
import { useCreateKmsKey } from "@/api/kms/queries"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { usageLabel } from "./key-labels"

/** The key specs offered, in order. */
const keySpecs = Object.keys(keyUsagesBySpec) as KeySpec[]

/** What each key spec is, beside its name in the select. */
const specDescriptions: Record<KeySpec, string> = {
  SYMMETRIC_DEFAULT: "AES-256, for encryption",
  RSA_2048: "RSA key pair",
  ECC_NIST_P256: "Elliptic-curve key pair",
  HMAC_256: "HMAC key",
}

const defaultSpec: KeySpec = "SYMMETRIC_DEFAULT"

/** Creates a key, with an optional alias, then opens it. */
export function CreateKeyDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [description, setDescription] = useState("")
  const [spec, setSpec] = useState<KeySpec>(defaultSpec)
  const [usage, setUsage] = useState<KeyUsage>(keyUsagesBySpec[defaultSpec][0])
  const [alias, setAlias] = useState("")
  const create = useCreateKmsKey(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setDescription("")
      setSpec(defaultSpec)
      setUsage(keyUsagesBySpec[defaultSpec][0])
      setAlias("")
      create.reset()
    }
  }

  // Each spec allows only some usages; switching spec picks its first.
  function onSpecChange(next: KeySpec) {
    setSpec(next)
    setUsage(keyUsagesBySpec[next][0])
  }

  const usages: readonly KeyUsage[] = keyUsagesBySpec[spec]

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let created: { id: string; aliasError?: unknown }
    try {
      created = await create.mutateAsync({
        description: description.trim() || undefined,
        spec,
        usage,
        alias: alias.trim() || undefined,
      })
    } catch {
      return // shown under the form
    }
    if (created.aliasError) {
      // The key exists without its alias; it can be added on the key's page.
      toast.error("Created key, but not its alias", {
        description: errorMessage(created.aliasError),
      })
    } else {
      toast.success("Created key")
    }
    onOpenChange(false)
    onCreated(created.id)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create key
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create key</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="key-description">Description (optional)</FieldLabel>
            <Input
              id="key-description"
              autoFocus
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
          </Field>
          <Field>
            <FieldLabel>Key spec</FieldLabel>
            <Select
              value={spec}
              onValueChange={(next) => onSpecChange((next as KeySpec | null) ?? defaultSpec)}
            >
              <SelectTrigger aria-label="Key spec" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {keySpecs.map((s) => (
                  <SelectItem key={s} value={s} label={s}>
                    {s}
                    <span className="text-muted-foreground">{specDescriptions[s]}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Key usage</FieldLabel>
            <Select
              value={usage}
              disabled={usages.length === 1}
              onValueChange={(next) => setUsage((next as KeyUsage | null) ?? usages[0])}
            >
              <SelectTrigger aria-label="Key usage" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {usages.map((u) => (
                  <SelectItem key={u} value={u} label={u}>
                    {u}
                    <span className="text-muted-foreground">{usageLabel(u)}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>
              {usages.length === 1
                ? `A ${spec} key can only ${usageLabel(usage).toLowerCase()}.`
                : "Fixed once the key exists."}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="key-alias">Alias (optional)</FieldLabel>
            <Input
              id="key-alias"
              autoComplete="off"
              spellCheck={false}
              placeholder="alias/app"
              value={alias}
              onValueChange={(value) => setAlias(value)}
            />
            <FieldDescription>
              A name for the key; alias/ is added if missing. Names starting alias/aws/ are AWS's.
            </FieldDescription>
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
