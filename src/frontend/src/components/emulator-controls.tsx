import { PlayIcon, RotateCwIcon, SquareIcon } from "lucide-react"

import type { Status } from "@/api/client"
import { useStartEmulator, useStopEmulator } from "@/api/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** What the UI can do about the emulator, from /api/status. */
export function emulatorMode(status: Status["emulator"]) {
  const state = status.managed.state
  if (state === "starting" || state === "running" || state === "stopping") {
    return state // ours
  }
  if (status.healthy) {
    return "external" // answering, but started outside slipwork ui: hands off
  }
  return status.canStart ? "startable" : "unavailable"
}

export function StartEmulatorButton({ size = "sm" }: { size?: "sm" | "default" }) {
  const start = useStartEmulator()
  return (
    <Button
      size={size}
      disabled={start.isPending}
      onClick={async () => {
        try {
          await start.mutateAsync()
        } catch (err) {
          toast.error("Couldn't start the emulator", { description: errorMessage(err) })
        }
      }}
    >
      <PlayIcon data-icon="inline-start" />
      Start emulator
    </Button>
  )
}

const stopWarning =
  "The emulator keeps its resources in memory: buckets, objects and everything else in it are lost."

export function StopEmulatorButton({ port }: { port: number }) {
  const stop = useStopEmulator()
  return (
    <ConfirmButton
      trigger={<Button variant="outline" size="sm" />}
      title={`Stop the emulator on port ${port}?`}
      description={stopWarning}
      confirmLabel="Stop"
      agentConfirm="Stops the emulator and loses all its state"
      done="Emulator stopped"
      failed="Couldn't stop the emulator"
      onConfirm={() => stop.mutateAsync()}
    >
      <SquareIcon data-icon="inline-start" />
      Stop
    </ConfirmButton>
  )
}

export function RestartEmulatorButton({ port }: { port: number }) {
  const stop = useStopEmulator()
  const start = useStartEmulator()
  return (
    <ConfirmButton
      trigger={<Button variant="outline" size="sm" />}
      title={`Restart the emulator on port ${port}?`}
      description={stopWarning}
      confirmLabel="Restart"
      agentConfirm="Restarts the emulator and loses all its state"
      done="Emulator restarting"
      failed="Couldn't restart the emulator"
      onConfirm={async () => {
        await stop.mutateAsync()
        await start.mutateAsync()
      }}
    >
      <RotateCwIcon data-icon="inline-start" />
      Restart
    </ConfirmButton>
  )
}
