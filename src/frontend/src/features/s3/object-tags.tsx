import { useState } from "react"

import type { ObjectRef, Tag } from "@/api/s3/client"
import { useObjectTags, usePutTags } from "@/api/s3/queries"
import { pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** An object's tags, edited in place: saving replaces the whole tag set. */
export function ObjectTags({ instance, object }: { instance: string; object: ObjectRef }) {
  const tags = useObjectTags(instance, object)
  if (tags.isPending) return <Skeleton className="h-24" />
  if (tags.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the object's tags</AlertTitle>
        <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
      </Alert>
    )
  }
  // Keyed by what was read, so the form starts over when the tags change.
  return (
    <TagsForm
      key={JSON.stringify(tags.data)}
      instance={instance}
      object={object}
      saved={tags.data}
    />
  )
}

function TagsForm(props: { instance: string; object: ObjectRef; saved: Tag[] }) {
  const [pairs, setPairs] = useState(props.saved)
  const save = usePutTags(props.instance, props.object)
  const problem = pairsProblem(pairs)
  const changed = JSON.stringify(pairs) !== JSON.stringify(props.saved)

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
        onClick={() =>
          save.mutate(
            pairs.map((p) => ({ key: p.key.trim(), value: p.value })),
            { onSuccess: () => toast.success(`Saved the tags of ${props.object.key}`) },
          )
        }
      >
        {save.isPending ? "Saving…" : "Save tags"}
      </Button>
    </div>
  )
}
