import { PencilIcon, RefreshCwIcon } from "lucide-react"
import { useState } from "react"

import type { KmsKeyDetails } from "@/api/kms/client"
import {
  useKmsKeyLastUsage,
  useKmsKeyPolicy,
  useKmsKeyRotation,
  useKmsKeyRotations,
  useKmsKeyTags,
  useKmsPublicKey,
  usePutKmsKeyPolicy,
  useRotateKmsKeyNow,
  useSaveKmsKeyTags,
  useSetKmsKeyRotation,
  useUpdateKmsKeyDescription,
} from "@/api/kms/queries"
import { CopyButton } from "@/components/copy-button"
import { type Pair, pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { pemFromDer, rotationDays, rotationPeriodProblem } from "./kms-data"

/** A section of the key's page: a heading, its actions, its body. */
function Section({
  id,
  title,
  actions,
  children,
}: {
  id: string
  title: string
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="font-heading font-medium">
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

/** Changes the key's description (UpdateKeyDescription). */
export function EditDescriptionDialog({
  instance,
  details,
}: {
  instance: string
  details: KmsKeyDetails
}) {
  const [open, setOpen] = useState(false)
  const [description, setDescription] = useState("")
  const update = useUpdateKmsKeyDescription(instance, details.id)

  function onOpenChange(next: boolean) {
    if (!next && update.isPending) return
    setOpen(next)
    if (next) setDescription(details.description ?? "")
    else update.reset()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await update.mutateAsync(description.trim())
    } catch {
      return // shown under the form
    }
    toast.success("Saved the description")
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="Edit the description" />}
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Description</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="kms-description">Description</FieldLabel>
            <Input
              id="kms-description"
              autoFocus
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
          </Field>
          {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** An asymmetric key's public key, as PEM, to copy. */
export function PublicKey({ instance, details }: { instance: string; details: KmsKeyDetails }) {
  const publicKey = useKmsPublicKey(instance, details.id)
  const pem = publicKey.data ? pemFromDer(publicKey.data) : undefined

  return (
    <Section
      id="kms-public-key-title"
      title="Public key"
      actions={pem && <CopyButton text={pem} what="public key" />}
    >
      <p className="text-sm text-muted-foreground">
        For code that verifies signatures or encrypts outside KMS.
      </p>
      {publicKey.isPending && <Skeleton className="h-24" />}
      {publicKey.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t get the public key</AlertTitle>
          <AlertDescription>{errorMessage(publicKey.error)}</AlertDescription>
        </Alert>
      )}
      {pem && (
        <pre className="overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">{pem}</pre>
      )}
    </Section>
  )
}

/** Automatic rotation (on or off, its period, the next date), Rotate now, and past rotations. */
export function Rotation({ instance, details }: { instance: string; details: KmsKeyDetails }) {
  const rotation = useKmsKeyRotation(instance, details.id)
  const rotations = useKmsKeyRotations(instance, details.id)
  const set = useSetKmsKeyRotation(instance, details.id)
  const rotateNow = useRotateKmsKeyNow(instance, details.id)
  const [period, setPeriod] = useState(String(rotationDays.default))
  const problem = rotationPeriodProblem(period)

  async function onToggle(enabled: boolean) {
    try {
      await set.mutateAsync(enabled ? { enabled, days: Number(period) } : { enabled })
    } catch (err) {
      toast.error("Couldn't change rotation", { description: errorMessage(err) })
      return
    }
    toast.success(enabled ? "Automatic rotation is on" : "Automatic rotation is off")
  }

  async function onRotateNow() {
    try {
      await rotateNow.mutateAsync()
    } catch (err) {
      toast.error("Couldn't rotate the key", { description: errorMessage(err) })
      return
    }
    toast.success("Rotated the key: new key material")
  }

  const status = rotation.data
  return (
    <Section
      id="kms-rotation-title"
      title="Rotation"
      actions={
        <Button variant="outline" disabled={rotateNow.isPending} onClick={() => void onRotateNow()}>
          <RefreshCwIcon data-icon="inline-start" />
          {rotateNow.isPending ? "Rotating…" : "Rotate now"}
        </Button>
      }
    >
      {rotation.isPending && <Skeleton className="h-10" />}
      {rotation.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t read rotation</AlertTitle>
          <AlertDescription>{errorMessage(rotation.error)}</AlertDescription>
        </Alert>
      )}
      {status && (
        <div className="flex flex-wrap items-end gap-4 text-sm">
          <div className="flex items-center gap-3">
            <Switch
              aria-label="Automatic rotation"
              checked={status.enabled}
              disabled={set.isPending || (!status.enabled && problem !== undefined)}
              onCheckedChange={(next) => void onToggle(next)}
            />
            <span>
              {status.enabled
                ? `Every ${status.periodDays ?? "?"} days; next ${status.next ? formatDate(status.next) : "—"}`
                : "Automatic rotation is off"}
            </span>
          </div>
          {!status.enabled && (
            <Field className="max-w-40" data-invalid={problem ? true : undefined}>
              <FieldLabel htmlFor="kms-rotation-period">Period (days)</FieldLabel>
              <Input
                id="kms-rotation-period"
                type="number"
                min={rotationDays.min}
                max={rotationDays.max}
                value={period}
                onValueChange={(next) => setPeriod(next)}
                aria-invalid={problem ? true : undefined}
              />
              {problem && <FieldError>{problem}</FieldError>}
            </Field>
          )}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Each rotation adds key material; ciphertext made before still decrypts.
      </p>
      {rotations.data && rotations.data.length > 0 && (
        <ul aria-label="Past rotations" className="flex flex-col gap-1 font-mono text-xs">
          {rotations.data.map((m) => (
            <li key={m.id}>
              {m.date ? formatDate(m.date) : "—"} · {m.type ?? "—"} · {m.state ?? "—"} ·{" "}
              <span className="text-muted-foreground">{m.id}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

/** When the key was last used, and since when KMS has been tracking. */
export function LastUsed({ instance, details }: { instance: string; details: KmsKeyDetails }) {
  const usage = useKmsKeyLastUsage(instance, details.id)
  if (!usage.data) return null
  const { operation, at, trackingSince } = usage.data
  return (
    <p className="text-sm">
      <span className="text-muted-foreground">Last used: </span>
      {operation ? `${operation}, ${at ? formatDate(at) : "—"}` : "never"}
      {trackingSince && (
        <span className="text-xs text-muted-foreground">
          {" "}
          (tracked since {formatDate(trackingSince)})
        </span>
      )}
    </p>
  )
}

/** The key policy as formatted JSON, editable. */
export function KeyPolicy({ instance, details }: { instance: string; details: KmsKeyDetails }) {
  const policy = useKmsKeyPolicy(instance, details.id)
  const put = usePutKmsKeyPolicy(instance, details.id)
  const [editing, setEditing] = useState<string>()
  let problem: string | undefined
  if (editing !== undefined) {
    try {
      JSON.parse(editing)
    } catch {
      problem = "Not valid JSON."
    }
  }
  const formatted = policy.data ? formatJson(policy.data) : ""

  async function save() {
    if (editing === undefined) return
    try {
      await put.mutateAsync(editing)
    } catch {
      return // shown below
    }
    toast.success("Saved the key policy")
    setEditing(undefined)
  }

  return (
    <Section
      id="kms-policy-title"
      title="Key policy"
      actions={
        details.awsManaged ? undefined : editing === undefined ? (
          <Button variant="outline" disabled={!policy.data} onClick={() => setEditing(formatted)}>
            <PencilIcon data-icon="inline-start" />
            Edit
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditing(undefined)}>
              Cancel
            </Button>
            <Button disabled={problem !== undefined || put.isPending} onClick={() => void save()}>
              {put.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        )
      }
    >
      <p className="text-sm text-muted-foreground">
        Who may use and manage the key. This instance enforces it: a statement denying the account
        makes its own calls fail.
      </p>
      {policy.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t read the key policy</AlertTitle>
          <AlertDescription>{errorMessage(policy.error)}</AlertDescription>
        </Alert>
      )}
      {editing === undefined ? (
        <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
          {formatted || "—"}
        </pre>
      ) : (
        <Field data-invalid={problem ? true : undefined}>
          <FieldLabel htmlFor="kms-policy" className="sr-only">
            Key policy
          </FieldLabel>
          <Textarea
            id="kms-policy"
            spellCheck={false}
            className="min-h-48 font-mono text-xs"
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
            aria-invalid={problem ? true : undefined}
          />
          {(problem || put.isError) && (
            <FieldError>{problem ?? errorMessage(put.error)}</FieldError>
          )}
          <FieldDescription>
            A policy that denies the account locks this console out of the key too, and only another
            policy change can undo it.
          </FieldDescription>
        </Field>
      )}
    </Section>
  )
}

/** JSON text formatted, or as it is when it isn't JSON. */
function formatJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/** The key's tags, editable. */
export function KeyTags({ instance, details }: { instance: string; details: KmsKeyDetails }) {
  const tags = useKmsKeyTags(instance, details.id)
  const save = useSaveKmsKeyTags(instance, details.id)
  const [editing, setEditing] = useState<Pair[]>()
  const problem = editing && editing.length > 0 ? pairsProblem(editing) : undefined

  async function onSave() {
    if (!editing || !tags.data) return
    try {
      await save.mutateAsync({ saved: tags.data, next: editing })
    } catch (err) {
      toast.error("Couldn't save the tags", { description: errorMessage(err) })
      return
    }
    toast.success("Saved the tags")
    setEditing(undefined)
  }

  return (
    <Section
      id="kms-tags-title"
      title="Tags"
      actions={
        details.awsManaged ? undefined : editing === undefined ? (
          <Button variant="outline" disabled={!tags.data} onClick={() => setEditing(tags.data)}>
            <PencilIcon data-icon="inline-start" />
            Edit tags
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditing(undefined)}>
              Cancel
            </Button>
            <Button
              disabled={problem !== undefined || save.isPending}
              onClick={() => void onSave()}
            >
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        )
      }
    >
      {tags.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t list tags</AlertTitle>
          <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
        </Alert>
      )}
      {editing !== undefined ? (
        <>
          <PairsEditor pairs={editing} onChange={setEditing} what="tag" />
          {problem && <p className="text-sm text-destructive">{problem}</p>}
        </>
      ) : tags.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tags.</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          {tags.data?.map((tag) => (
            <div key={tag.key} className="contents">
              <dt className="font-mono text-xs">{tag.key}</dt>
              <dd className="font-mono text-xs break-all">{tag.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Section>
  )
}
