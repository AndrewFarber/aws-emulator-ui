import { RotateCcwIcon } from "lucide-react"

import { useRestoreSecret } from "@/api/secretsmanager/queries"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** Cancels a secret's scheduled deletion (RestoreSecret); it needs no confirmation. */
export function RestoreSecretButton({ instance, secret }: { instance: string; secret: string }) {
  const restore = useRestoreSecret(instance)

  async function onRestore() {
    try {
      await restore.mutateAsync(secret)
    } catch (err) {
      toast.error(`Couldn't restore ${secret}`, { description: errorMessage(err) })
      return
    }
    toast.success(`Restored ${secret}`)
  }

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={`Restore ${secret}`}
      disabled={restore.isPending}
      onClick={onRestore}
    >
      <RotateCcwIcon data-icon="inline-start" />
      {restore.isPending ? "Restoring…" : "Restore"}
    </Button>
  )
}
