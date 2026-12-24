import { Trash2Icon } from "lucide-react"
import { useState } from "react"
import type { RegionParams } from "@/api/types"

import type { VpcDeleteStep } from "@/api/vpc/client"
import { useDeleteVpc } from "@/api/vpc/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { deleteStepLabels } from "./labels"

/** What EC2 wants gone before it deletes a VPC, and the switch's label that removes it first. */
const blockers =
  "subnets, internet gateways, route tables besides the main one, or security groups besides the default one"
const cleanupLabel =
  "Delete its subnets, route tables (not the main one), internet gateways (detached first) and security groups (not the default one) first"

/**
 * Deletes a VPC after asking. EC2 refuses while the VPC still has things in
 * it, so the dialog offers to delete those first, showing each step.
 */
export function DeleteVpcButton({
  where,
  vpcId,
  onDeleted,
  size = "icon-sm",
}: {
  where: RegionParams
  vpcId: string
  onDeleted?: () => void
  /** icon-sm in a table row; default beside a page's title. */
  size?: "icon-sm" | "default"
}) {
  const remove = useDeleteVpc(where)
  const [cleanup, setCleanup] = useState(false)
  const [step, setStep] = useState<VpcDeleteStep | undefined>(undefined)
  const what = `VPC ${vpcId}`

  async function deleteVpc() {
    try {
      await remove.mutateAsync({ vpcId, cleanup, onStep: setStep })
    } finally {
      setStep(undefined)
    }
    onDeleted?.()
  }

  const description = (
    <span className="flex flex-col gap-3">
      <span>This can't be undone. EC2 won't delete it while it has {blockers}.</span>
      <span className="flex items-center gap-3">
        <Switch aria-label={cleanupLabel} checked={cleanup} onCheckedChange={setCleanup} />
        <span>{cleanupLabel}</span>
      </span>
      {step && (
        <span role="status" className="font-medium text-foreground">
          {deleteStepLabels[step]}
        </span>
      )}
    </span>
  )

  const trigger =
    size === "icon-sm" ? (
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />
    ) : (
      <Button variant="outline" aria-label={`Delete ${what}`} />
    )

  return (
    <ConfirmButton
      trigger={trigger}
      title={`Delete ${what}?`}
      description={description}
      confirmLabel={cleanup ? "Delete all" : "Delete"}
      agentConfirm={
        cleanup
          ? `Permanently deletes ${what} and its subnets, route tables, internet gateways and security groups`
          : `Permanently deletes ${what}`
      }
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={deleteVpc}
    >
      <Trash2Icon data-icon={size === "icon-sm" ? undefined : "inline-start"} />
      {size === "default" && "Delete"}
    </ConfirmButton>
  )
}
