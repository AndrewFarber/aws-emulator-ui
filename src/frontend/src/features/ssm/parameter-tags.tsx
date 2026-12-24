import { useState } from "react"
import type { ParameterTag } from "@/api/ssm/client"
import { useParameterTags, useSaveParameterTags } from "@/api/ssm/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * A parameter's tags, edited in place apart from its value (SSM refuses tags
 * on a new version): saving removes the dropped keys and adds the rest.
 */
export function ParameterTags({ where, name }: { where: RegionParams; name: string }) {
  const tags = useParameterTags(where, name)
  if (tags.isPending) return <Skeleton className="h-24" />
  if (tags.isError) {
    return <CallFailed error={tags.error}>Couldn't read the parameter's tags</CallFailed>
  }
  // Keyed by what was read, so the form starts over when the tags change.
  return <TagsForm key={JSON.stringify(tags.data)} where={where} name={name} saved={tags.data} />
}

function TagsForm(props: { where: RegionParams; name: string; saved: ParameterTag[] }) {
  const [pairs, setPairs] = useState(props.saved)
  const save = useSaveParameterTags(props.where, props.name)
  const problem = pairsProblem(pairs)
  const changed = JSON.stringify(pairs) !== JSON.stringify(props.saved)

  // Not mutate's onSuccess: saving refetches the tags, which remounts this form
  // (it's keyed by them) before mutate's callbacks run, so they never would.
  async function submit() {
    try {
      await save.mutateAsync({ saved: props.saved, edited: pairs })
    } catch {
      return // shown under the form
    }
    toast.success(`Saved the tags of ${props.name}`)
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
