import { PlayIcon, SquareIcon } from "lucide-react"
import { useSetTrailLogging } from "@/api/cloudtrail/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * Starts a trail's logging, or stops it after asking, as AWS's console does:
 * a stopped trail delivers no log files until it starts again.
 */
export function LoggingButton({
  where,
  name,
  logging,
}: {
  where: RegionParams
  name: string
  logging: boolean
}) {
  const setLogging = useSetTrailLogging(where)

  if (logging) {
    return (
      <ConfirmButton
        trigger={
          <Button variant="outline" size="sm" aria-label={`Stop logging for trail ${name}`} />
        }
        title={`Stop logging for trail ${name}?`}
        description="It delivers no log files until you start it again. The event history keeps recording calls either way."
        confirmLabel="Stop logging"
        agentConfirm={`Stops trail ${name} from delivering log files`}
        done={`Stopped logging for trail ${name}`}
        failed={`Couldn't stop logging for trail ${name}`}
        onConfirm={() => setLogging.mutateAsync({ name, logging: false })}
      >
        <SquareIcon data-icon="inline-start" />
        Stop logging
      </ConfirmButton>
    )
  }

  async function start() {
    try {
      await setLogging.mutateAsync({ name, logging: true })
    } catch (err) {
      toast.error(`Couldn't start logging for trail ${name}`, { description: errorMessage(err) })
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={`Start logging for trail ${name}`}
      disabled={setLogging.isPending}
      onClick={start}
    >
      <PlayIcon data-icon="inline-start" />
      Start logging
    </Button>
  )
}
