import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateSecret } from "@/api/secretsmanager/queries"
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
import { toast } from "@/components/ui/toast"
// Shared with S3's object tags; a follow-up can move them to components/.
import { pairsProblem, type Pair as TagPair } from "@/features/s3/objects"
import { PairsEditor } from "@/features/s3/pairs-editor"
import { errorMessage } from "@/lib/format"
import { KmsKeyField } from "./kms-key-field"
import { SecretValueField } from "./secret-value-field"
import { draftProblem, draftValue, emptyDraft } from "./value-draft"

/**
 * Creates a secret with a text value, typed as plain text or as key/value
 * pairs (a password generated into any of them), with its KMS key and tags.
 */
export function CreateSecretDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [draft, setDraft] = useState(emptyDraft)
  const [kmsKeyId, setKmsKeyId] = useState("")
  const [tags, setTags] = useState<TagPair[]>([])
  const create = useCreateSecret(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setDescription("")
      setDraft(emptyDraft())
      setKmsKeyId("")
      setTags([])
      create.reset()
    }
  }

  const secret = name.trim()
  const tagsProblem = pairsProblem(tags)
  const problem = draftProblem(draft) ?? tagsProblem

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({
        name: secret,
        description: description.trim() || undefined,
        value: draftValue(draft),
        kmsKeyId: kmsKeyId || undefined,
        tags: tags.map((t) => ({ key: t.key.trim(), value: t.value })),
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created secret "${secret}"`)
    onOpenChange(false)
    onCreated(secret)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create secret
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create secret</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="secret-name">Name</FieldLabel>
            <Input
              id="secret-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
            <FieldDescription>
              Up to 512 characters: letters, numbers and /_+=.@- (for a path, such as app/db).
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="secret-description">Description (optional)</FieldLabel>
            <Input
              id="secret-description"
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="secret-value">Value</FieldLabel>
            <SecretValueField
              instance={instance}
              id="secret-value"
              draft={draft}
              onChange={setDraft}
            />
          </Field>
          <KmsKeyField instance={instance} value={kmsKeyId} onChange={setKmsKeyId} />
          <Field>
            <FieldLabel>Tags (optional)</FieldLabel>
            <PairsEditor pairs={tags} onChange={setTags} what="tag" />
            {tagsProblem && <FieldError>{tagsProblem}</FieldError>}
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              title={problem}
              disabled={!secret || problem !== undefined || create.isPending}
            >
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
