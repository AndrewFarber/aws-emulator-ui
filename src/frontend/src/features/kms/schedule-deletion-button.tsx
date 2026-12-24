import { Trash2Icon } from "lucide-react"
import { useId, useState } from "react"
import { useScheduleKmsKeyDeletion } from "@/api/kms/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

/** The waiting period KMS allows before deleting a key, in days. */
const shortestWindow = 7
const longestWindow = 30

/**
 * Schedules a key's deletion after a waiting period (7 to 30 days, 7 by
 * default: locally the person wants keys gone). Like ConfirmDelete, it asks first and leaves agents out.
 */
export function ScheduleDeletionButton({
  where,
  keyId,
  label,
}: {
  where: RegionParams
  keyId: string
  /** The key's name for people: its alias, or its ID. */
  label: string
}) {
  const id = useId()
  const [days, setDays] = useState(String(shortestWindow))
  const schedule = useScheduleKmsKeyDeletion(where)
  const what = `key ${label}`

  async function confirm() {
    const windowDays = Number(days)
    const valid =
      Number.isInteger(windowDays) && windowDays >= shortestWindow && windowDays <= longestWindow
    if (!valid) {
      throw new Error(`The waiting period is ${shortestWindow} to ${longestWindow} days.`)
    }
    await schedule.mutateAsync({ key: keyId, days: windowDays })
  }

  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Schedule deletion of ${what}?`}
      description={
        <span className="flex flex-col gap-3">
          <span>
            The key is unusable from now on. Until the waiting period ends, the deletion can be
            cancelled; after that the key, and anything only it can decrypt, is gone.
          </span>
          <span className="flex items-center gap-2">
            <label htmlFor={`${id}-days`}>Waiting period</label>
            <Input
              id={`${id}-days`}
              type="number"
              min={shortestWindow}
              max={longestWindow}
              className="w-20"
              value={days}
              onValueChange={(value) => setDays(value)}
            />
            <span>days</span>
          </span>
        </span>
      }
      confirmLabel="Schedule deletion"
      agentConfirm={`Schedules ${what} for deletion after ${days} days`}
      done={`Scheduled ${what} for deletion in ${days} days`}
      failed={`Couldn't schedule deletion of ${what}`}
      onConfirm={confirm}
    >
      <Trash2Icon data-icon="inline-start" />
      Schedule deletion
    </ConfirmButton>
  )
}
