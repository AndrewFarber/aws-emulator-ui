import { Trash2Icon } from "lucide-react"
import { useState } from "react"
import type { HostedZone } from "@/api/route53/client"
import { useDeleteHostedZone } from "@/api/route53/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"

/** The apex SOA and NS records every zone keeps until it is deleted. */
const defaultRecordCount = 2

/**
 * Deletes a hosted zone. Route 53 refuses while the zone holds records other
 * than its apex SOA and NS, so the dialog offers to delete those first.
 */
export function DeleteHostedZoneButton({
  where,
  zone,
  onDeleted,
}: {
  where: RegionParams
  zone: HostedZone
  onDeleted?: () => void
}) {
  const remove = useDeleteHostedZone(where)
  const [deleteRecords, setDeleteRecords] = useState(false)
  const extraRecords = zone.recordCount - defaultRecordCount
  const hasRecords = extraRecords > 0
  const what = `hosted zone ${zone.name}`
  // Only delete the records when the zone has some and the person asked to.
  const withRecords = hasRecords && deleteRecords

  async function confirm() {
    await remove.mutateAsync({ zone: zone.id, deleteRecords: withRecords })
    onDeleted?.()
  }

  let description: React.ReactNode = "This can't be undone."
  if (hasRecords) {
    description = (
      <span className="flex flex-col gap-3">
        <span>
          It holds {extraRecords} {extraRecords === 1 ? "record" : "records"} besides its SOA and
          NS. Route 53 won't delete a zone until those are gone.
        </span>
        <span className="flex items-center gap-3">
          <Switch
            aria-label="Delete its records first"
            checked={deleteRecords}
            onCheckedChange={setDeleteRecords}
          />
          <span>Delete its records first</span>
        </span>
      </span>
    )
  }

  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />}
      title={`Delete ${what}?`}
      description={description}
      confirmLabel={withRecords ? "Delete zone and records" : "Delete"}
      agentConfirm={
        withRecords
          ? `Permanently deletes ${what} and every record in it`
          : `Permanently deletes ${what}`
      }
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={confirm}
    >
      <Trash2Icon />
    </ConfirmButton>
  )
}
