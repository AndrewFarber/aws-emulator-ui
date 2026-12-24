import { useState } from "react"
import { useQueueTags, useSaveTags } from "@/api/sqs/queries"
import { type Pair, tagPairs } from "@/api/sqs/settings"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** A queue's tags, edited in place: saving tags what's new or changed and untags the rest. */
export function TagsTab({
  where,
  queue,
  url,
}: {
  where: RegionParams
  queue: string
  url: string
}) {
  const tags = useQueueTags(where, url)
  if (tags.isPending) return <Skeleton className="h-24" />
  if (tags.isError) {
    return <CallFailed error={tags.error}>Couldn&apos;t read the queue&apos;s tags</CallFailed>
  }
  const saved = tagPairs(tags.data)
  // Keyed by what was read, so the form starts over when the tags change.
  return (
    <TagsForm key={JSON.stringify(saved)} where={where} queue={queue} url={url} saved={saved} />
  )
}

function TagsForm(props: { where: RegionParams; queue: string; url: string; saved: Pair[] }) {
  const [pairs, setPairs] = useState(props.saved)
  const save = useSaveTags(props.where, props.url)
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
    toast.success(`Saved the tags of ${props.queue}`)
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
