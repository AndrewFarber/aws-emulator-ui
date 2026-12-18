import { EyeIcon, EyeOffIcon, PlusIcon, XIcon } from "lucide-react"
import { useState } from "react"

import {
  currentStage,
  moveStageTo,
  removeStage,
  stageProblem,
  versionWithStage,
} from "@/api/secretsmanager/changes"
import type { SecretVersion } from "@/api/secretsmanager/client"
import { useMoveStage, useRevealSecretValue } from "@/api/secretsmanager/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { ValueView } from "./value-view"

/** A version ID, shortened for a sentence: its first eight characters. */
function shortId(id: string): string {
  return id.slice(0, 8)
}

/**
 * Every version of a secret, newest first: each one's value on request, and
 * its staging labels, which can move. A scheduled secret's versions can only
 * be read about, not changed or read.
 */
export function SecretVersions({
  instance,
  secret,
  versions,
  scheduled,
}: {
  instance: string
  secret: string
  /** The versions query's state, from the page, which polls it during a rotation. */
  versions: { isPending: boolean; isError: boolean; error: unknown; data?: SecretVersion[] }
  scheduled: boolean
}) {
  let body: React.ReactNode
  if (versions.isPending) {
    body = <Skeleton className="h-16" />
  } else if (versions.isError || versions.data === undefined) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list versions</AlertTitle>
        <AlertDescription>{errorMessage(versions.error)}</AlertDescription>
      </Alert>
    )
  } else if (versions.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No versions: the secret has no value.</p>
  } else {
    const all = versions.data
    body = (
      <div className="flex flex-col divide-y rounded-lg border">
        {all.map((v) => (
          <VersionRow
            key={v.id}
            instance={instance}
            secret={secret}
            version={v}
            versions={all}
            scheduled={scheduled}
          />
        ))}
      </div>
    )
  }

  return (
    <section aria-labelledby="versions-title" className="flex flex-col gap-3">
      <h2 id="versions-title" className="font-heading font-medium">
        Versions
      </h2>
      <p className="text-xs text-muted-foreground">
        AWSCURRENT is the value read by default, AWSPREVIOUS the one before it, AWSPENDING the one
        rotation is making. A version with no label is deprecated, and AWS removes those past 100.
      </p>
      {body}
    </section>
  )
}

function VersionRow({
  instance,
  secret,
  version,
  versions,
  scheduled,
}: {
  instance: string
  secret: string
  version: SecretVersion
  versions: SecretVersion[]
  scheduled: boolean
}) {
  const reveal = useRevealSecretValue(instance, secret, version.id)
  const move = useMoveStage(instance, secret)
  const isCurrent = version.stages.includes(currentStage)
  const current = versionWithStage(versions, currentStage)

  async function makeCurrent() {
    await move.mutateAsync(moveStageTo(versions, currentStage, version.id))
  }

  async function removeLabel(stage: string) {
    try {
      await move.mutateAsync(removeStage(stage, version.id))
    } catch (err) {
      toast.error(`Couldn't remove ${stage}`, { description: errorMessage(err) })
      return
    }
    toast.success(`Removed ${stage} from version ${shortId(version.id)}`)
  }

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-xs break-all">{version.id}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            Created {version.created ? formatDate(version.created) : "—"}
          </span>
        </div>
        {!scheduled && (
          <div className="flex flex-wrap gap-2">
            {reveal.data ? (
              <Button variant="outline" size="sm" onClick={() => reveal.reset()}>
                <EyeOffIcon data-icon="inline-start" />
                Hide value
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                aria-label={`Show the value of version ${version.id}`}
                disabled={reveal.isPending}
                onClick={() => reveal.mutate()}
              >
                <EyeIcon data-icon="inline-start" />
                {reveal.isPending ? "Reading…" : "Show value"}
              </Button>
            )}
            {!isCurrent && (
              <ConfirmButton
                trigger={
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Make version ${version.id} current`}
                  />
                }
                title={`Make version ${shortId(version.id)} current?`}
                description={
                  current
                    ? `AWSCURRENT moves here from version ${shortId(current)}, so reads of ` +
                      `${secret} get this value. Making that version current again undoes it.`
                    : `AWSCURRENT goes on this version, so reads of ${secret} get this value.`
                }
                confirmLabel="Make current"
                agentConfirm={`Makes version ${version.id} of ${secret} its current value`}
                done={`Version ${shortId(version.id)} is now current`}
                failed="Couldn't make the version current"
                onConfirm={makeCurrent}
              >
                Make current
              </ConfirmButton>
            )}
            <AddLabelDialog
              instance={instance}
              secret={secret}
              version={version}
              versions={versions}
            />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {version.stages.length === 0 && (
          <span className="text-xs text-muted-foreground">No labels (deprecated)</span>
        )}
        {version.stages.map((stage) => (
          <Badge key={stage} variant={stage === currentStage ? "default" : "secondary"}>
            {stage}
            {/* AWSCURRENT only moves, by making another version current. */}
            {!scheduled && stage !== currentStage && (
              <RemoveLabelButton
                stage={stage}
                version={version}
                last={version.stages.length === 1}
                busy={move.isPending}
                onRemove={() => removeLabel(stage)}
              />
            )}
          </Badge>
        ))}
      </div>
      {reveal.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't read this version's value</AlertTitle>
          <AlertDescription>{errorMessage(reveal.error)}</AlertDescription>
        </Alert>
      )}
      {reveal.data && (
        <ValueView value={reveal.data} label={`Value of version ${shortId(version.id)}`} />
      )}
    </div>
  )
}

/**
 * Takes a label off a version. Taking its last one leaves the version
 * deprecated, which AWS may remove, so that asks first.
 */
function RemoveLabelButton({
  stage,
  version,
  last,
  busy,
  onRemove,
}: {
  stage: string
  version: SecretVersion
  last: boolean
  busy: boolean
  onRemove: () => Promise<void>
}) {
  const label = `Remove ${stage} from version ${version.id}`
  if (!last) {
    return (
      <Button variant="ghost" size="icon-xs" aria-label={label} disabled={busy} onClick={onRemove}>
        <XIcon />
      </Button>
    )
  }
  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-xs" aria-label={label} />}
      title={`Remove ${stage}, this version's last label?`}
      description={
        "With no label the version is deprecated: it can't be read by label, and AWS removes " +
        "deprecated versions once a secret has more than 100."
      }
      confirmLabel="Remove label"
      agentConfirm={`Removes the last label of version ${version.id}, deprecating it`}
      done={`Removed ${stage}`}
      failed={`Couldn't remove ${stage}`}
      onConfirm={onRemove}
    >
      <XIcon />
    </ConfirmButton>
  )
}

/** Puts a staging label on a version, moving it from the version that has it. */
function AddLabelDialog({
  instance,
  secret,
  version,
  versions,
}: {
  instance: string
  secret: string
  version: SecretVersion
  versions: SecretVersion[]
}) {
  const [open, setOpen] = useState(false)
  const [stage, setStage] = useState("")
  const move = useMoveStage(instance, secret)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setStage("")
      move.reset()
    }
  }

  const trimmed = stage.trim()
  const problem = stageProblem(version, trimmed)
  const holder = trimmed ? versionWithStage(versions, trimmed) : undefined

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await move.mutateAsync(moveStageTo(versions, trimmed, version.id))
    } catch {
      return // shown under the form
    }
    toast.success(`Labeled version ${shortId(version.id)} ${trimmed}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" aria-label={`Add a label to version ${version.id}`} />
        }
      >
        <PlusIcon data-icon="inline-start" />
        Label
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Label version {shortId(version.id)}</DialogTitle>
            <DialogDescription>
              Code reads a labeled version with GetSecretValue's VersionStage. A label is on one
              version at most, so it moves here from the version that has it.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`label-${version.id}`}>Label</FieldLabel>
            <Input
              id={`label-${version.id}`}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. blue"
              value={stage}
              onValueChange={(value) => setStage(value)}
            />
            {holder && holder !== version.id && (
              <FieldDescription>
                Moves {trimmed} from version {shortId(holder)}.
              </FieldDescription>
            )}
          </Field>
          {trimmed && problem && <FieldError>{problem}</FieldError>}
          {move.isError && <FieldError>{errorMessage(move.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || move.isPending}>
              {move.isPending ? "Labeling…" : "Add label"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
