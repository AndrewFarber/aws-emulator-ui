import { useNavigate } from "@tanstack/react-router"
import { CircleAlertIcon, LoaderIcon } from "lucide-react"

import type { Status } from "@/api/client"
import { emulatorMode, StartEmulatorButton } from "@/components/emulator-controls"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { errorMessage } from "@/lib/format"

/** The header badge; it opens the Emulator page. */
export function EmulatorStatusBadge({ status, error }: { status?: Status; error: unknown }) {
  const navigate = useNavigate()
  let dot = "bg-muted-foreground"
  let label = "Checking emulator…"
  let title: string | undefined
  if (error) {
    dot = "bg-destructive"
    label = "slipwork API unreachable"
    title = errorMessage(error)
  } else if (status) {
    const emu = status.emulator
    const mode = emulatorMode(emu)
    title = emu.error ?? emu.endpoint
    if (mode === "starting" || mode === "stopping") {
      dot = "bg-amber-500 animate-pulse"
      label = `Emulator :${emu.port} ${mode}…`
    } else if (emu.healthy) {
      dot = "bg-emerald-500"
      label = `Emulator :${emu.port} · ${emu.region}${mode === "external" ? " · external" : ""}`
    } else {
      dot = "bg-destructive"
      label = `Emulator :${emu.port} offline`
    }
  }
  return (
    <Button variant="ghost" size="sm" title={title} onClick={() => navigate({ to: "/emulator" })}>
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      {label}
    </Button>
  )
}

/** Shown above every page while the emulator isn't answering. */
export function EmulatorOfflineAlert({ status }: { status?: Status }) {
  if (!status || status.emulator.healthy) {
    return null
  }
  const emu = status.emulator
  const mode = emulatorMode(emu)
  if (mode === "starting") {
    return (
      <Alert>
        <LoaderIcon className="animate-spin" />
        <AlertTitle>Starting the emulator on port {emu.port}…</AlertTitle>
        <AlertDescription>Pages load as soon as it answers.</AlertDescription>
      </Alert>
    )
  }
  const lastRun = emu.managed.state === "exited" ? emu.managed.error : undefined
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle>AWS Emulator isn't running on port {emu.port}</AlertTitle>
      <AlertDescription>
        {mode === "startable" ? (
          <p>Start it here; it runs until you stop it or slipwork ui exits.</p>
        ) : (
          <p>
            aws-emulator isn't on slipwork ui's PATH, so start it yourself:{" "}
            <code>aws-emulator -p {emu.port} --telemetry off</code>. This page reconnects by itself.
          </p>
        )}
        {lastRun && <p className="font-mono text-xs">Last run: {lastRun}</p>}
      </AlertDescription>
      {mode === "startable" && (
        <AlertAction>
          <StartEmulatorButton />
        </AlertAction>
      )}
    </Alert>
  )
}
