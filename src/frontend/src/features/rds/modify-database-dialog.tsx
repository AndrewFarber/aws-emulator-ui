import { PencilIcon } from "lucide-react"
import { useState } from "react"
import { type DbInstance, dbInstanceClasses } from "@/api/rds/client"
import { useModifyDbInstance } from "@/api/rds/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"

/** The longest automated backup retention RDS allows, in days. */
const longestRetention = 35

/** Whether text is a whole number from low to high. */
function isWholeBetween(text: string, low: number, high: number): boolean {
  const n = Number(text)
  return text.trim() !== "" && Number.isInteger(n) && n >= low && n <= high
}

/** Changes a DB instance's class, storage, backup retention and deletion protection. */
export function ModifyDatabaseDialog({
  where,
  db,
  disabled,
}: {
  where: RegionParams
  db: DbInstance
  disabled: boolean
}) {
  const [instanceClass, setInstanceClass] = useState(db.instanceClass)
  const [storage, setStorage] = useState(String(db.storageGb))
  const [retention, setRetention] = useState(String(db.backupRetentionDays))
  const [deletionProtection, setDeletionProtection] = useState(db.deletionProtection)
  const [applyImmediately, setApplyImmediately] = useState(true)
  const modify = useModifyDbInstance(where, db.identifier)

  // The class list, plus the DB instance's own class when it isn't one of them.
  const classes: string[] = [...dbInstanceClasses]
  if (!classes.includes(db.instanceClass)) {
    classes.unshift(db.instanceClass)
  }

  // Each time it opens, start from the DB instance as it is now.
  const dialog = useFormDialog({
    mutation: modify,
    onOpen: () => {
      setInstanceClass(db.instanceClass)
      setStorage(String(db.storageGb))
      setRetention(String(db.backupRetentionDays))
      setDeletionProtection(db.deletionProtection)
      setApplyImmediately(true)
    },
  })

  const ready =
    isWholeBetween(storage, db.storageGb, 65536) && isWholeBetween(retention, 0, longestRetention)

  async function save() {
    await modify.mutateAsync({
      instanceClass,
      storageGb: Number(storage),
      backupRetentionDays: Number(retention),
      deletionProtection,
      applyImmediately,
    })
    toast.success(
      applyImmediately
        ? `Modifying database "${db.identifier}"`
        : `Changes to "${db.identifier}" wait for its maintenance window`,
    )
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PencilIcon data-icon="inline-start" />
          Modify
        </>
      }
      triggerRender={<Button variant="outline" disabled={disabled} />}
      title={<>Modify {db.identifier}</>}
      description="Changes to the class and storage take effect now or in the next maintenance window."
      mutation={modify}
      onSubmit={save}
      submitLabel="Save"
      pendingLabel="Saving…"
      disabled={!ready}
    >
      <Field>
        <FieldLabel>DB instance class</FieldLabel>
        <Select
          value={instanceClass}
          onValueChange={(next) => setInstanceClass(next ?? instanceClass)}
        >
          <SelectTrigger aria-label="DB instance class" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {classes.map((option) => (
              <SelectItem key={option} value={option} label={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel htmlFor="rds-modify-storage">Allocated storage (GiB)</FieldLabel>
        <Input
          id="rds-modify-storage"
          type="number"
          min={db.storageGb}
          value={storage}
          onValueChange={(value) => setStorage(value)}
        />
        <FieldDescription>Storage can grow but never shrink.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="rds-modify-retention">Backup retention (days)</FieldLabel>
        <Input
          id="rds-modify-retention"
          type="number"
          min={0}
          max={longestRetention}
          value={retention}
          onValueChange={(value) => setRetention(value)}
        />
        <FieldDescription>0 to {longestRetention}; 0 turns automated backups off.</FieldDescription>
      </Field>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Deletion protection"
          checked={deletionProtection}
          onCheckedChange={setDeletionProtection}
        />
        <span>Deletion protection: refuse to delete the database while it&apos;s on</span>
      </div>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Apply immediately"
          checked={applyImmediately}
          onCheckedChange={setApplyImmediately}
        />
        <span>Apply immediately, rather than in the next maintenance window</span>
      </div>
    </FormDialog>
  )
}
