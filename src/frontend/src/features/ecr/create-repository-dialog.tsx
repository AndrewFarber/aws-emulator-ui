import { PlusIcon } from "lucide-react"
import { useState } from "react"

import type { EcrEncryptionType, EcrTagMutability } from "@/api/ecr/client"
import { useCreateEcrRepository } from "@/api/ecr/queries"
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

/** The tag mutability choices, as the select shows them. */
const mutabilityOptions: { value: EcrTagMutability; label: string }[] = [
  { value: "MUTABLE", label: "Mutable: a tag can move to a newer image" },
  { value: "IMMUTABLE", label: "Immutable: a tag, once pushed, never moves" },
]

/** The encryption choices, as the select shows them. */
const encryptionOptions: { value: EcrEncryptionType; label: string }[] = [
  { value: "AES256", label: "AES-256 (ECR-managed keys)" },
  { value: "KMS", label: "KMS key" },
]

/** Creates a repository, then opens it. */
export function CreateRepositoryDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [tagMutability, setTagMutability] = useState<EcrTagMutability>("MUTABLE")
  const [scanOnPush, setScanOnPush] = useState(false)
  const [encryptionType, setEncryptionType] = useState<EcrEncryptionType>("AES256")
  const [kmsKey, setKmsKey] = useState("")
  const create = useCreateEcrRepository(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setTagMutability("MUTABLE")
      setScanOnPush(false)
      setEncryptionType("AES256")
      setKmsKey("")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const repository = name.trim()
    try {
      await create.mutateAsync({
        name: repository,
        tagMutability,
        scanOnPush,
        encryptionType,
        kmsKey,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created repository ${repository}`)
    onOpenChange(false)
    onCreated(repository)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create repository
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create repository</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="ecr-repository-name">Repository name</FieldLabel>
            <Input
              id="ecr-repository-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
            <FieldDescription>
              Lowercase letters, numbers, and . _ - /, such as team/web-app.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Tag mutability</FieldLabel>
            <Select
              value={tagMutability}
              onValueChange={(next) =>
                setTagMutability((next as EcrTagMutability | null) ?? tagMutability)
              }
            >
              <SelectTrigger aria-label="Tag mutability" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {mutabilityOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value} label={option.label}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch
              aria-label="Scan on push"
              checked={scanOnPush}
              onCheckedChange={setScanOnPush}
            />
            <span>Scan on push: scan each image for vulnerabilities as it arrives</span>
          </div>
          <Field>
            <FieldLabel>Encryption</FieldLabel>
            <Select
              value={encryptionType}
              onValueChange={(next) =>
                setEncryptionType((next as EcrEncryptionType | null) ?? encryptionType)
              }
            >
              <SelectTrigger aria-label="Encryption" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {encryptionOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value} label={option.label}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>This can't be changed once the repository exists.</FieldDescription>
          </Field>
          {encryptionType === "KMS" && (
            <Field>
              <FieldLabel htmlFor="ecr-kms-key">KMS key</FieldLabel>
              <Input
                id="ecr-kms-key"
                autoComplete="off"
                spellCheck={false}
                placeholder="Key ID, ARN or alias"
                value={kmsKey}
                onValueChange={(value) => setKmsKey(value)}
              />
              <FieldDescription>Leave it empty for ECR's AWS managed key.</FieldDescription>
            </Field>
          )}
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
