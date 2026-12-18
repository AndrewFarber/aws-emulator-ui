import { PencilIcon } from "lucide-react"
import { useState } from "react"

import { type DbInstance, dbInstanceClasses } from "@/api/rds/client"
import { useModifyDbInstance } from "@/api/rds/queries"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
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
import { errorMessage } from "@/lib/format"

/** The longest automated backup retention RDS allows, in days. */
const longestRetention = 35

/** Whether text is a whole number from low to high. */
function isWholeBetween(text: string, low: number, high: number): boolean {
  const n = Number(text)
  return text.trim() !== "" && Number.isInteger(n) && n >= low && n <= high
}

/** Changes a DB instance's class, storage, backup retention and deletion protection. */
export function ModifyDatabaseDialog({
  instance,
  db,
  disabled,
}: {
  instance: string
  db: DbInstance
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const [instanceClass, setInstanceClass] = useState(db.instanceClass)
  const [storage, setStorage] = useState(String(db.storageGb))
  const [retention, setRetention] = useState(String(db.backupRetentionDays))
  const [deletionProtection, setDeletionProtection] = useState(db.deletionProtection)
  const [applyImmediately, setApplyImmediately] = useState(true)
  const modify = useModifyDbInstance(instance, db.identifier)

  // The class list, plus the DB instance's own class when it isn't one of them.
  const classes: string[] = [...dbInstanceClasses]
  if (!classes.includes(db.instanceClass)) {
    classes.unshift(db.instanceClass)
  }

  function onOpenChange(next: boolean) {
    setOpen(next)
    // Each time it opens, start from the DB instance as it is now.
    if (next) {
      setInstanceClass(db.instanceClass)
      setStorage(String(db.storageGb))
      setRetention(String(db.backupRetentionDays))
      setDeletionProtection(db.deletionProtection)
      setApplyImmediately(true)
      modify.reset()
    }
  }

  const ready =
    isWholeBetween(storage, db.storageGb, 65536) && isWholeBetween(retention, 0, longestRetention)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await modify.mutateAsync({
        instanceClass,
        storageGb: Number(storage),
        backupRetentionDays: Number(retention),
        deletionProtection,
        applyImmediately,
      })
    } catch {
      return // shown under the form
    }
    toast.success(
      applyImmediately
        ? `Modifying database "${db.identifier}"`
        : `Changes to "${db.identifier}" wait for its maintenance window`,
    )
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" disabled={disabled} />}>
        <PencilIcon data-icon="inline-start" />
        Modify
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Modify {db.identifier}</DialogTitle>
            <DialogDescription>
              Changes to the class and storage take effect now or in the next maintenance window.
            </DialogDescription>
          </DialogHeader>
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
            <FieldDescription>
              0 to {longestRetention}; 0 turns automated backups off.
            </FieldDescription>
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
          {modify.isError && <FieldError>{errorMessage(modify.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || modify.isPending}>
              {modify.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
