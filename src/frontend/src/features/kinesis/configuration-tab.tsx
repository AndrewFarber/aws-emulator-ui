import { useState } from "react"

import { retentionBounds, retentionLabel, type Stream } from "@/api/kinesis/map"
import {
  useSaveStreamTags,
  useSetEncryption,
  useSetMode,
  useSetRetention,
  useStreamTags,
} from "@/api/kinesis/queries"
import { type Pair, pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** A stream's capacity mode, retention, encryption and tags, each changed in place. */
export function ConfigurationTab({ instance, stream }: { instance: string; stream: Stream }) {
  const mode = useSetMode(instance, stream.name, stream.arn)
  const encryption = useSetEncryption(instance, stream.name)
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="mode-title" className="flex flex-col gap-2">
        <h2 id="mode-title" className="font-medium">
          Capacity mode
        </h2>
        <div className="flex items-center gap-3 text-sm">
          <Switch
            aria-label="On demand"
            checked={stream.onDemand}
            disabled={mode.isPending}
            onCheckedChange={(on) => mode.mutate(on)}
          />
          <span>
            {stream.onDemand ? "On demand" : "Provisioned"}, {stream.openShards ?? "…"} open shards.
            AWS allows two switches a day.
          </span>
        </div>
        {mode.isError && <FieldError>{errorMessage(mode.error)}</FieldError>}
      </section>
      <RetentionForm instance={instance} stream={stream} />
      <section aria-labelledby="encryption-title" className="flex flex-col gap-2">
        <h2 id="encryption-title" className="font-medium">
          Server-side encryption
        </h2>
        <div className="flex items-center gap-3 text-sm">
          <Switch
            aria-label="Server-side encryption"
            checked={stream.encrypted ?? false}
            disabled={encryption.isPending}
            onCheckedChange={(on) => encryption.mutate(on)}
          />
          <span>
            {stream.encrypted ? `On, with ${stream.keyId ?? "a KMS key"}` : "Off"}. Turned on here,
            it uses the AWS managed key alias/aws/kinesis.
          </span>
        </div>
        {encryption.isError && <FieldError>{errorMessage(encryption.error)}</FieldError>}
      </section>
      <section aria-labelledby="tags-title" className="flex flex-col gap-2">
        <h2 id="tags-title" className="font-medium">
          Tags
        </h2>
        <Tags instance={instance} stream={stream.name} />
      </section>
    </div>
  )
}

function RetentionForm({ instance, stream }: { instance: string; stream: Stream }) {
  const current = stream.retentionHours ?? retentionBounds.min
  const [hours, setHours] = useState(String(current))
  const set = useSetRetention(instance, stream.name)
  const n = Number(hours)
  const ok = Number.isInteger(n) && n >= retentionBounds.min && n <= retentionBounds.max

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await set.mutateAsync({ from: current, hours: n })
    } catch {
      return // shown under the form
    }
    toast.success(`${stream.name} keeps records ${retentionLabel(n)}`)
  }

  return (
    <form onSubmit={submit} aria-labelledby="retention-title" className="flex flex-col gap-2">
      <h2 id="retention-title" className="font-medium">
        Data retention
      </h2>
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-40" data-invalid={ok ? undefined : true}>
          <FieldLabel htmlFor="retention-hours">Hours</FieldLabel>
          <Input
            id="retention-hours"
            type="number"
            min={retentionBounds.min}
            max={retentionBounds.max}
            value={hours}
            onValueChange={(value) => setHours(value)}
          />
        </Field>
        <Button type="submit" variant="outline" disabled={!ok || n === current || set.isPending}>
          Save
        </Button>
      </div>
      <FieldDescription>
        Now {retentionLabel(current)}; from {retentionLabel(retentionBounds.min)} to{" "}
        {retentionLabel(retentionBounds.max)} ({retentionBounds.max.toLocaleString("en-US")} hours).
      </FieldDescription>
      {set.isError && <FieldError>{errorMessage(set.error)}</FieldError>}
    </form>
  )
}

function Tags({ instance, stream }: { instance: string; stream: string }) {
  const tags = useStreamTags(instance, stream)
  if (tags.isPending) return <Skeleton className="h-16" />
  if (tags.isError) return <FieldError>{errorMessage(tags.error)}</FieldError>
  // Keyed by what was read, so the form starts over when the tags change.
  return (
    <TagsForm
      key={JSON.stringify(tags.data)}
      instance={instance}
      stream={stream}
      saved={tags.data}
    />
  )
}

function TagsForm(props: { instance: string; stream: string; saved: Pair[] }) {
  const [pairs, setPairs] = useState(props.saved)
  const save = useSaveStreamTags(props.instance, props.stream)
  const problem = pairsProblem(pairs)
  const changed = JSON.stringify(pairs) !== JSON.stringify(props.saved)

  // Not mutate's onSuccess: saving refetches the tags, which remounts this form
  // (it's keyed by them) before mutate's callbacks run, so they never would.
  async function submit() {
    try {
      await save.mutateAsync({ saved: props.saved, next: pairs })
    } catch {
      return // shown under the form
    }
    toast.success(`Saved the tags of ${props.stream}`)
  }

  return (
    <div className="flex flex-col gap-3">
      {props.saved.length === 0 && pairs.length === 0 && (
        <p className="text-sm text-muted-foreground">No tags.</p>
      )}
      <PairsEditor pairs={pairs} onChange={setPairs} what="tag" />
      {problem && <FieldError>{problem}</FieldError>}
      {save.isError && <FieldError>{errorMessage(save.error)}</FieldError>}
      <Button
        size="sm"
        className="self-start"
        disabled={!changed || problem !== undefined || save.isPending}
        onClick={submit}
      >
        {save.isPending ? "Saving…" : "Save tags"}
      </Button>
    </div>
  )
}
