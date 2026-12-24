import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateKmsKey } from "@/api/kms/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { type Pair, pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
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
import { whereText } from "@/lib/region-choice"
import { usageLabel } from "./key-labels"
import { keySpecs, usagesOf } from "./kms-data"

/** What a key spec is, beside its name in the select. */
function specDescription(spec: string): string {
  if (spec === "SYMMETRIC_DEFAULT") return "AES-256, for encryption"
  if (spec.startsWith("RSA_")) return "RSA key pair"
  if (spec.startsWith("ECC_")) return "Elliptic-curve key pair"
  if (spec === "SM2") return "SM2 key pair (China Regions)"
  if (spec.startsWith("ML_DSA_")) return "ML-DSA, post-quantum signing"
  if (spec.startsWith("ML_KEM_")) return "ML-KEM, post-quantum key encapsulation"
  return "HMAC key"
}

const defaultSpec = "SYMMETRIC_DEFAULT"

/** Creates a key, with an optional alias, then opens it. */
export function CreateKeyDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (key: string) => void
}) {
  const [description, setDescription] = useState("")
  const [spec, setSpec] = useState(defaultSpec)
  const [usage, setUsage] = useState(usagesOf(defaultSpec)[0] ?? "")
  const [alias, setAlias] = useState("")
  const [tags, setTags] = useState<Pair[]>([])
  const create = useCreateKmsKey(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setDescription("")
      setSpec(defaultSpec)
      setUsage(usagesOf(defaultSpec)[0] ?? "")
      setAlias("")
      setTags([])
    },
  })

  // Each spec allows only some usages; switching spec picks its first.
  function onSpecChange(next: string) {
    setSpec(next)
    setUsage(usagesOf(next)[0] ?? "")
  }

  const usages = usagesOf(spec)
  const tagsProblem = tags.length > 0 ? pairsProblem(tags) : undefined

  async function save() {
    const created = await create.mutateAsync({
      description: description.trim() || undefined,
      spec,
      usage,
      tags,
      alias: alias.trim() || undefined,
    })
    if (created.aliasError) {
      // The key exists without its alias; it can be added on the key's page.
      toast.error("Created key, but not its alias", {
        description: errorMessage(created.aliasError),
      })
    } else {
      toast.success("Created key")
    }
    onCreated(created.id)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create key
        </>
      }
      title="Create key"
      description={<>In {whereText(where)} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={tagsProblem !== undefined}
    >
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
          onValueChange={(next) => onSpecChange((next as string | null) ?? defaultSpec)}
        >
          <SelectTrigger aria-label="Key spec" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {keySpecs.map(({ spec: s }) => (
              <SelectItem key={s} value={s} label={s}>
                {s}
                <span className="text-muted-foreground">{specDescription(s)}</span>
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
          onValueChange={(next) => setUsage((next as string | null) ?? usages[0] ?? "")}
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
      <Field>
        <FieldLabel>Tags (optional)</FieldLabel>
        <PairsEditor pairs={tags} onChange={setTags} what="tag" />
        {tagsProblem && <FieldError>{tagsProblem}</FieldError>}
      </Field>
    </FormDialog>
  )
}
