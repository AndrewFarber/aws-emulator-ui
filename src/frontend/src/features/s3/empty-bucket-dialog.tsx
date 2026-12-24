import { EraserIcon } from "lucide-react"
import { useState } from "react"
import { useEmptyBucket } from "@/api/s3/queries"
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

/**
 * Deletes every object, version and delete marker in a bucket, once the person
 * types its name (as AWS's console asks); then the bucket can be deleted.
 */
export function EmptyBucketDialog({ where, bucket }: { where: RegionParams; bucket: string }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState("")
  const empty = useEmptyBucket(where)
  const agentConfirm = `Permanently deletes everything in bucket "${bucket}"`

  function onOpenChange(next: boolean) {
    if (empty.isPending) return
    setOpen(next)
    if (!next) {
      setTyped("")
      empty.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let count: number
    try {
      count = await empty.mutateAsync(bucket)
    } catch {
      return // shown below
    }
    toast.success(`Emptied "${bucket}"`, {
      description: `Deleted ${count} ${count === 1 ? "object or version" : "objects and versions"}`,
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        data-agent-confirm={agentConfirm}
        render={<Button variant="ghost" size="icon-sm" aria-label={`Empty bucket "${bucket}"`} />}
      >
        <EraserIcon />
      </DialogTrigger>
      <DialogContent data-agent-confirm={agentConfirm}>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Empty bucket "{bucket}"?</DialogTitle>
            <DialogDescription>
              Deletes every object in it, with every version and delete marker. This can't be
              undone. The bucket and its settings stay.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={empty.isError || undefined}>
            <FieldLabel htmlFor="empty-confirm">Type the bucket's name to confirm</FieldLabel>
            <Input
              id="empty-confirm"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onValueChange={(value) => setTyped(value)}
            />
            {empty.isError && <FieldError>{errorMessage(empty.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button
              type="submit"
              variant="destructive"
              disabled={typed !== bucket || empty.isPending}
            >
              {empty.isPending ? "Emptying…" : "Empty"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
