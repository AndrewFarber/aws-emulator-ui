import { useState } from "react"

import type { SecretTag } from "@/api/secretsmanager/client"
import { useSaveSecretTags } from "@/api/secretsmanager/queries"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { toast } from "@/components/ui/toast"
// Shared with S3's object tags; a follow-up can move them to components/.
import { pairsProblem } from "@/features/s3/objects"
import { PairsEditor } from "@/features/s3/pairs-editor"
import { errorMessage } from "@/lib/format"

/**
 * A secret's tags, edited in place: saving removes the tags taken out
 * (UntagResource), then adds and changes the rest (TagResource).
 */
export function SecretTags({
  instance,
  secret,
  tags,
}: {
  instance: string
  secret: string
  tags: SecretTag[]
}) {
  return (
    <section aria-labelledby="tags-title" className="flex flex-col gap-3">
      <h2 id="tags-title" className="font-heading font-medium">
        Tags
      </h2>
      {/* Keyed by what was read, so the form starts over when the tags change. */}
      <TagsForm key={JSON.stringify(tags)} instance={instance} secret={secret} saved={tags} />
    </section>
  )
}

function TagsForm(props: { instance: string; secret: string; saved: SecretTag[] }) {
  const [pairs, setPairs] = useState(props.saved)
  const save = useSaveSecretTags(props.instance, props.secret)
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
    toast.success(`Saved the tags of ${props.secret}`)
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
