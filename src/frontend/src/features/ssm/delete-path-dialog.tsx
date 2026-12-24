import { Trash2Icon } from "lucide-react"
import { useState } from "react"
import type { DeleteOutcome } from "@/api/ssm/client"
import { useDeleteParameters } from "@/api/ssm/queries"
import type { RegionParams } from "@/api/types"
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { parameterCount } from "./values"

/**
 * Deletes every parameter under a path, at every level (DeleteParameters, 10
 * a call), once the person types the path. names are the ones the list holds
 * under it; any SSM couldn't delete are listed.
 */
export function DeletePathDialog({
  where,
  path,
  names,
  onDeleted,
}: {
  where: RegionParams
  path: string
  names: string[]
  onDeleted: (deleted: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState("")
  const [invalid, setInvalid] = useState<string[]>([])
  const remove = useDeleteParameters(where)
  const agentConfirm = `Permanently deletes ${parameterCount(names.length)} under ${path}`

  function onOpenChange(next: boolean) {
    if (remove.isPending) return
    setOpen(next)
    if (!next) {
      setTyped("")
      setInvalid([])
      remove.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let outcome: DeleteOutcome
    try {
      outcome = await remove.mutateAsync(names)
    } catch {
      return // shown below
    }
    onDeleted(outcome.deleted)
    if (outcome.invalid.length > 0) {
      setInvalid(outcome.invalid)
      return
    }
    toast.success(`Deleted ${parameterCount(outcome.deleted.length)} under ${path}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger data-agent-confirm={agentConfirm} render={<Button variant="outline" />}>
        <Trash2Icon data-icon="inline-start" />
        Delete everything under {path}
      </DialogTrigger>
      <DialogContent data-agent-confirm={agentConfirm}>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Delete everything under {path}?</DialogTitle>
            <DialogDescription>
              Deletes {parameterCount(names.length)} at every level under it, with every version.
              This can't be undone.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={remove.isError || invalid.length > 0 || undefined}>
            <FieldLabel htmlFor="delete-path-confirm">Type the path to confirm</FieldLabel>
            <Input
              id="delete-path-confirm"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              className="font-mono text-xs"
              value={typed}
              onValueChange={(value) => setTyped(value)}
            />
            {invalid.length > 0 && (
              <FieldError>SSM couldn't delete {invalid.join(", ")}.</FieldError>
            )}
            {remove.isError && <FieldError>{errorMessage(remove.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button
              type="submit"
              variant="destructive"
              disabled={typed !== path || names.length === 0 || remove.isPending}
            >
              {remove.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
