import { Trash2Icon } from "lucide-react"
import { useState } from "react"
import type { DistributionDeleteStep } from "@/api/cloudfront/client"
import { useDeleteDistribution } from "@/api/cloudfront/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"

/** What each step of a delete says while it runs. */
const stepLabels: Record<DistributionDeleteStep, string> = {
  disabling: "Disabling the distribution…",
  deploying: "Waiting until the change is deployed…",
  deleting: "Deleting the distribution…",
}

/**
 * An icon button that deletes a distribution after asking. CloudFront deletes
 * only a disabled, deployed distribution, so an enabled one is disabled and
 * waited for first; the dialog shows each step while it runs.
 */
export function DeleteDistributionButton({
  where,
  id,
  enabled,
  onDeleted,
}: {
  where: RegionParams
  id: string
  enabled: boolean
  onDeleted?: () => void
}) {
  const remove = useDeleteDistribution(where)
  const [step, setStep] = useState<DistributionDeleteStep | undefined>(undefined)
  const what = `distribution ${id}`

  async function deleteDistribution() {
    try {
      await remove.mutateAsync({ id, onStep: setStep })
    } finally {
      setStep(undefined)
    }
    onDeleted?.()
  }

  const description = enabled
    ? "It's enabled, so it's disabled first, then deleted once that change is deployed. It stops serving right away. This can't be undone."
    : "It stops serving and its invalidations go with it. This can't be undone."

  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />}
      title={`Delete ${what}?`}
      description={
        <span className="flex flex-col gap-2">
          <span>{description}</span>
          {step && (
            <span role="status" className="font-medium text-foreground">
              {stepLabels[step]}
            </span>
          )}
        </span>
      }
      confirmLabel={enabled ? "Disable and delete" : "Delete"}
      agentConfirm={`Permanently deletes ${what}`}
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={deleteDistribution}
    >
      <Trash2Icon />
    </ConfirmButton>
  )
}
