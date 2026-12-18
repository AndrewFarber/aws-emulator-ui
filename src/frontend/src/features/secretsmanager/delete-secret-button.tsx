import { Trash2Icon } from "lucide-react"
import { useId, useState } from "react"

import { useDeleteSecret } from "@/api/secretsmanager/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"

/** The recovery window Secrets Manager allows, in days. */
const shortestWindow = 7
const longestWindow = 30

/**
 * Deletes a secret after a recovery window (7 to 30 days, 30 by default), or
 * at once without recovery. A secret already scheduled for deletion can only
 * be deleted at once. Like ConfirmDelete, it asks first and leaves agents out.
 */
export function DeleteSecretButton({
  instance,
  secret,
  scheduled,
  withLabel = false,
  onDeleted,
}: {
  instance: string
  secret: string
  /** Whether the secret is already scheduled for deletion. */
  scheduled: boolean
  /** A labeled outline button rather than an icon. */
  withLabel?: boolean
  /** Called after the deletion, with whether it was immediate. */
  onDeleted?: (force: boolean) => void
}) {
  const id = useId()
  const [days, setDays] = useState(String(longestWindow))
  const [chosenForce, setChosenForce] = useState(false)
  const remove = useDeleteSecret(instance)

  // A scheduled secret can't get a new window; deleting it is always immediate.
  const force = scheduled || chosenForce
  const what = `secret "${secret}"`

  async function confirm() {
    if (force) {
      await remove.mutateAsync({ name: secret, deletion: { force: true } })
    } else {
      const recoveryDays = Number(days)
      const valid =
        Number.isInteger(recoveryDays) &&
        recoveryDays >= shortestWindow &&
        recoveryDays <= longestWindow
      if (!valid) {
        throw new Error(`The recovery window is ${shortestWindow} to ${longestWindow} days.`)
      }
      await remove.mutateAsync({ name: secret, deletion: { recoveryDays } })
    }
    onDeleted?.(force)
  }

  const trigger = withLabel ? (
    <Button variant="outline" />
  ) : (
    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />
  )

  return (
    <ConfirmButton
      trigger={trigger}
      title={`Delete ${what}?`}
      description={
        <span className="flex flex-col gap-3">
          <span>
            {scheduled
              ? "It's already scheduled for deletion. This deletes it now, with no way to restore it."
              : "During the recovery window it can be restored; after that it's gone."}
          </span>
          {!scheduled && (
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
          {!scheduled && (
            <span className="flex items-center gap-3">
              <Switch
                aria-label="Delete now, without recovery"
                checked={chosenForce}
                onCheckedChange={setChosenForce}
              />
              <span>Delete now, without recovery</span>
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
      <Trash2Icon data-icon={withLabel ? "inline-start" : undefined} />
      {withLabel && "Delete"}
    </ConfirmButton>
  )
}
