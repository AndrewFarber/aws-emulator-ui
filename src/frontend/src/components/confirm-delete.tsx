import { Trash2Icon } from "lucide-react"

import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"

type Props = {
  /** What is deleted, for the button's label and the question, e.g. `bucket "logs"`. */
  what: string
  description?: string
  onConfirm: () => Promise<unknown>
}

/** An icon button that asks before deleting; agents must leave it to a person. */
export function ConfirmDelete({ what, description, onConfirm }: Props) {
  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />}
      title={`Delete ${what}?`}
      description={description ?? "This can't be undone."}
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes ${what}`}
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={onConfirm}
    >
      <Trash2Icon />
    </ConfirmButton>
  )
}
