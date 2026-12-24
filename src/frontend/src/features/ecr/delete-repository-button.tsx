import { Trash2Icon } from "lucide-react"
import { useState } from "react"
import { useDeleteEcrRepository } from "@/api/ecr/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"

/**
 * Deletes a repository. ECR refuses one that still holds images, so the
 * dialog offers to delete its images too (DeleteRepository's force).
 */
export function DeleteRepositoryButton({
  where,
  repository,
  onDeleted,
}: {
  where: RegionParams
  repository: string
  onDeleted?: () => void
}) {
  const remove = useDeleteEcrRepository(where)
  const [force, setForce] = useState(false)
  const what = `repository ${repository}`

  async function confirm() {
    await remove.mutateAsync({ repository, force })
    onDeleted?.()
  }

  const description = (
    <span className="flex flex-col gap-3">
      <span>ECR won't delete a repository that still holds images, unless they go with it.</span>
      <span className="flex items-center gap-3">
        <Switch aria-label="Delete its images too" checked={force} onCheckedChange={setForce} />
        <span>Delete its images too</span>
      </span>
    </span>
  )

  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />}
      title={`Delete ${what}?`}
      description={description}
      confirmLabel={force ? "Delete repository and images" : "Delete"}
      agentConfirm={
        force ? `Permanently deletes ${what} and every image in it` : `Permanently deletes ${what}`
      }
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={confirm}
    >
      <Trash2Icon />
    </ConfirmButton>
  )
}
