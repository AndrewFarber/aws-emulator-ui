import { Trash2Icon } from "lucide-react"
import { useState } from "react"

import type { StackSummary } from "@/api/cloudformation/client"
import { useDeleteStack, useStackResources } from "@/api/cloudformation/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"

/**
 * Deletes a stack and the stack resources it created. When its last delete
 * failed, the stack resources that failed to delete can be kept instead (RetainResources).
 */
export function DeleteStackButton({
  instance,
  stack,
  compact,
  onDeleted,
}: {
  instance: string
  stack: StackSummary
  /** An icon button, for a table row. */
  compact?: boolean
  onDeleted?: () => void
}) {
  const deleteStack = useDeleteStack(instance)
  const [retain, setRetain] = useState<string[]>([])
  const deleteFailed = stack.status === "DELETE_FAILED"
  const what = `stack "${stack.name}"`
  const trigger = compact ? (
    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />
  ) : (
    <Button variant="outline" />
  )

  return (
    <ConfirmButton
      trigger={trigger}
      title={`Delete ${what}?`}
      description={
        <>
          CloudFormation deletes the stack resources the stack created, then the stack. This can't
          be undone.
          {deleteFailed && (
            <RetainChoices
              instance={instance}
              stack={stack.name}
              chosen={retain}
              onChange={setRetain}
            />
          )}
        </>
      }
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes ${what} and its stack resources`}
      done={`Deleting ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={async () => {
        await deleteStack.mutateAsync({ stack: stack.name, retainResources: retain })
        onDeleted?.()
      }}
    >
      <Trash2Icon data-icon={compact ? undefined : "inline-start"} />
      {!compact && "Delete"}
    </ConfirmButton>
  )
}

/** Switches for the stack resources that failed to delete, to keep them this time. */
function RetainChoices({
  instance,
  stack,
  chosen,
  onChange,
}: {
  instance: string
  stack: string
  chosen: string[]
  onChange: (chosen: string[]) => void
}) {
  const resources = useStackResources(instance, stack, "DELETE_FAILED")
  const failed = (resources.data ?? []).filter((r) => r.status === "DELETE_FAILED")
  if (failed.length === 0) {
    return null
  }

  function toggle(logicalId: string, on: boolean) {
    const others = chosen.filter((id) => id !== logicalId)
    onChange(on ? [...others, logicalId] : others)
  }

  return (
    <span className="mt-3 flex flex-col gap-2">
      <span>The last delete failed. Keep these stack resources instead of deleting them:</span>
      {failed.map((r) => (
        <span key={r.logicalId} className="flex items-center gap-3">
          <Switch
            aria-label={`Keep ${r.logicalId}`}
            checked={chosen.includes(r.logicalId)}
            onCheckedChange={(on) => toggle(r.logicalId, on)}
          />
          <span className="font-mono text-xs">
            {r.logicalId} ({r.type})
          </span>
        </span>
      ))}
    </span>
  )
}
