import { Trash2Icon } from "lucide-react"
import { useId, useState } from "react"
import type { DbDeletion, DbInstance } from "@/api/rds/client"
import { useDeleteDbInstance, useTurnOffDeletionProtection } from "@/api/rds/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"

/**
 * Deletes a DB instance, by default without a final snapshot, or with one of
 * a chosen name. A DB instance with deletion protection on can't be deleted, so
 * it offers to turn that off first. Like ConfirmDelete, it asks first and
 * leaves agents out.
 */
export function DeleteDatabaseButton({
  where,
  db,
  withLabel = false,
  onDeleted,
}: {
  where: RegionParams
  db: DbInstance
  /** A labeled outline button rather than an icon. */
  withLabel?: boolean
  onDeleted?: () => void
}) {
  const id = useId()
  const [skipFinalSnapshot, setSkipFinalSnapshot] = useState(true)
  const [finalSnapshot, setFinalSnapshot] = useState(`${db.identifier}-final`)
  const [turnOffProtection, setTurnOffProtection] = useState(false)
  const remove = useDeleteDbInstance(where)
  const unprotect = useTurnOffDeletionProtection(where)
  const what = `database "${db.identifier}"`

  async function confirm() {
    if (db.deletionProtection && !turnOffProtection) {
      throw new Error("Deletion protection is on. Turn it off to delete the database.")
    }
    const snapshot = finalSnapshot.trim()
    if (!skipFinalSnapshot && snapshot === "") {
      throw new Error("Name the final snapshot, or skip it.")
    }
    if (db.deletionProtection) {
      await unprotect.mutateAsync(db.identifier)
    }
    const deletion: DbDeletion = skipFinalSnapshot
      ? { skipFinalSnapshot: true }
      : { skipFinalSnapshot: false, finalSnapshot: snapshot }
    await remove.mutateAsync({ identifier: db.identifier, deletion })
    onDeleted?.()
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
          <span>Its data and automated backups are deleted with it.</span>
          {db.deletionProtection && (
            <span className="flex items-center gap-3">
              <Switch
                aria-label="Turn off deletion protection"
                checked={turnOffProtection}
                onCheckedChange={setTurnOffProtection}
              />
              <span>Deletion protection is on. Turn it off, then delete</span>
            </span>
          )}
          <span className="flex items-center gap-3">
            <Switch
              aria-label="Skip the final snapshot"
              checked={skipFinalSnapshot}
              onCheckedChange={setSkipFinalSnapshot}
            />
            <span>Skip the final snapshot</span>
          </span>
          {!skipFinalSnapshot && (
            <span className="flex items-center gap-2">
              <label htmlFor={`${id}-final-snapshot`}>Final snapshot</label>
              <Input
                id={`${id}-final-snapshot`}
                autoComplete="off"
                spellCheck={false}
                className="flex-1"
                value={finalSnapshot}
                onValueChange={(value) => setFinalSnapshot(value)}
              />
            </span>
          )}
        </span>
      }
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes ${what}`}
      done={`Deleting ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={confirm}
    >
      <Trash2Icon data-icon={withLabel ? "inline-start" : undefined} />
      {withLabel && "Delete"}
    </ConfirmButton>
  )
}
