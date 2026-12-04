import { Trash2Icon } from "lucide-react"
import { useState } from "react"

import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"

/** What IAM wants gone before it deletes each, and the switch that removes it first. */
export const cleanups = {
  user: {
    blockers: "access keys, policies or group memberships",
    cleanupLabel: "Remove its access keys, policies and group memberships first",
  },
  role: {
    blockers: "policies or instance profiles",
    cleanupLabel: "Remove its policies and instance profiles first",
  },
  policy: {
    blockers: "attachments or versions besides the default",
    cleanupLabel: "Detach it everywhere and delete its other versions first",
  },
} as const

/**
 * Deletes a user, role or policy. IAM refuses while it still has things
 * attached, so the dialog offers to remove those first.
 */
export function DeleteWithCleanupButton({
  what,
  blockers,
  cleanupLabel,
  onConfirm,
  size = "icon-sm",
}: {
  /** What is deleted, e.g. `user app`. */
  what: string
  /** What IAM wants gone first, e.g. "its access keys, policies and group memberships". */
  blockers: string
  /** The switch's label, e.g. "Remove its access keys, policies and group memberships first". */
  cleanupLabel: string
  onConfirm: (cleanup: boolean) => Promise<unknown>
  /** icon-sm in a table row; default beside a page's title. */
  size?: "icon-sm" | "default"
}) {
  const [cleanup, setCleanup] = useState(false)

  const description = (
    <span className="flex flex-col gap-3">
      <span>This can't be undone. IAM won't delete it while it has {blockers}.</span>
      <span className="flex items-center gap-3">
        <Switch aria-label={cleanupLabel} checked={cleanup} onCheckedChange={setCleanup} />
        <span>{cleanupLabel}</span>
      </span>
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
      confirmLabel={cleanup ? "Remove and delete" : "Delete"}
      agentConfirm={
        cleanup
          ? `Permanently deletes ${what} after removing ${blockers}`
          : `Permanently deletes ${what}`
      }
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={() => onConfirm(cleanup)}
    >
      <Trash2Icon data-icon={size === "icon-sm" ? undefined : "inline-start"} />
      {size === "default" && "Delete"}
    </ConfirmButton>
  )
}
