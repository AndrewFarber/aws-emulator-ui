import { Trash2Icon } from "lucide-react"
import { useId, useState } from "react"
import type { SecretDeletion } from "@/api/secretsmanager/client"
import { useDeleteSecret } from "@/api/secretsmanager/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { errorMessage } from "@/lib/format"
import {
  type DeletionResult,
  deletionFailures,
  deletionPlan,
  longestWindow,
  recoveryWindowProblem,
  type SecretToDelete,
  shortestWindow,
} from "./list"

/**
 * Deletes one secret or several: after a recovery window (7 to 30 days, 30
 * by default), during which each can be restored, or, when chosen, at once
 * without recovery. A secret already scheduled for deletion can only be
 * deleted at once; a recovery window leaves it as it is. Like ConfirmDelete,
 * it asks first and leaves agents out.
 */
export function DeleteSecretButton({
  where,
  secrets,
  variant = "icon",
  onDeleted,
}: {
  where: RegionParams
  secrets: SecretToDelete[]
  /** An icon (a row), a labeled outline button (a page), or "Delete N picked" (the list's). */
  variant?: "icon" | "label" | "count"
  /** Called after the deletions, with whether they were immediate. */
  onDeleted?: (force: boolean) => void
}) {
  const id = useId()
  const [days, setDays] = useState(String(longestWindow))
  const [chosenForce, setChosenForce] = useState(false)
  const remove = useDeleteSecret(where)

  // Secrets already scheduled get no new window; deleting them is always immediate.
  const allScheduled = secrets.every((s) => s.scheduled)
  const someScheduled = secrets.some((s) => s.scheduled)
  const force = allScheduled || chosenForce
  const what = secrets.length === 1 ? `secret "${secrets[0]?.name}"` : `${secrets.length} secrets`

  async function confirm() {
    const problem = force ? undefined : recoveryWindowProblem(days)
    if (problem) throw new Error(problem)
    const deletion: SecretDeletion = force ? { force: true } : { recoveryDays: Number(days) }
    // One call each, one after another, so every failure has its own reason.
    const results: DeletionResult[] = []
    for (const d of deletionPlan(secrets, deletion)) {
      try {
        await remove.mutateAsync(d)
        results.push({ name: d.name })
      } catch (err) {
        results.push({ name: d.name, error: errorMessage(err) })
      }
    }
    const failures = deletionFailures(results)
    if (failures) throw new Error(failures)
    onDeleted?.(force)
  }

  const trigger =
    variant === "icon" ? (
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />
    ) : (
      <Button variant="outline" />
    )

  const one = secrets.length === 1
  let explanation: string
  if (allScheduled) {
    explanation = one
      ? "It's already scheduled for deletion. This deletes it now, with no way to restore it."
      : "They're already scheduled for deletion. This deletes them now, with no way back."
  } else if (force) {
    explanation = "Deleted now, without recovery: the name is free at once; nothing restores it."
  } else {
    explanation =
      "During the recovery window a secret can be restored, and its name can't be used again; " +
      "after that it's gone."
  }

  return (
    <ConfirmButton
      trigger={trigger}
      title={`Delete ${what}?`}
      description={
        <span className="flex flex-col gap-3">
          <span>{explanation}</span>
          {!allScheduled && (
            <span className="flex items-center gap-2">
              <label htmlFor={`${id}-days`}>Recovery window</label>
              <Input
                id={`${id}-days`}
                type="number"
                min={shortestWindow}
                max={longestWindow}
                className="w-20"
                disabled={chosenForce}
                value={days}
                onValueChange={(value) => setDays(value)}
              />
              <span>days</span>
            </span>
          )}
          {!allScheduled && (
            <span className="flex items-center gap-3">
              <Switch
                aria-label="Delete now, without recovery"
                checked={chosenForce}
                onCheckedChange={setChosenForce}
              />
              <span className="font-medium text-destructive">
                Delete now, without recovery (can't be undone)
              </span>
            </span>
          )}
          {someScheduled && !allScheduled && !chosenForce && (
            <span>
              Those already scheduled for deletion keep their window; only Delete now removes them.
            </span>
          )}
        </span>
      }
      confirmLabel={force ? "Delete now" : "Schedule deletion"}
      agentConfirm={
        force ? `Permanently deletes ${what}` : `Schedules ${what} for deletion after ${days} days`
      }
      done={force ? `Deleted ${what}` : `Scheduled ${what} for deletion in ${days} days`}
      failed={`Couldn't delete ${what}`}
      onConfirm={confirm}
    >
      <Trash2Icon data-icon={variant === "icon" ? undefined : "inline-start"} />
      {variant === "label" && "Delete"}
      {variant === "count" && `Delete ${secrets.length} picked`}
    </ConfirmButton>
  )
}
