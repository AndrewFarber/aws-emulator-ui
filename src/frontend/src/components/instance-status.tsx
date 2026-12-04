import { useNavigate } from "@tanstack/react-router"
import { CircleAlertIcon, LoaderIcon } from "lucide-react"

import { StartInstanceDialog } from "@/components/instance-controls"
import { useInstanceChoice } from "@/components/instance-provider"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { errorMessage } from "@/lib/format"

/** The header badge for the current instance; it opens the Instances page. */
export function InstanceBadge() {
  const { current, error } = useInstanceChoice()
  const navigate = useNavigate()

  let dot = "bg-muted-foreground"
  let label = "Looking for instances…"
  let title: string | undefined
  if (error) {
    dot = "bg-destructive"
    label = "Engine unreachable"
    title = errorMessage(error)
  } else if (current) {
    const state = current.process?.state
    title = current.error ?? current.endpoint
    if (state === "starting" || state === "stopping") {
      dot = "bg-amber-500 animate-pulse"
      label = `${current.id} ${state}…`
    } else if (current.healthy) {
      dot = "bg-emerald-500"
      const region = current.details?.region
      label = [current.id, region, current.ownership === "external" ? "external" : undefined]
        .filter(Boolean)
        .join(" · ")
    } else {
      dot = "bg-destructive"
      label = `${current.id} offline`
    }
  } else if (current === undefined) {
    label = "No instance"
  }

  return (
    <Button variant="ghost" size="sm" title={title} onClick={() => navigate({ to: "/instances" })}>
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      {label}
    </Button>
  )
}

/** Shown above every page while there is no healthy instance to work on. */
export function InstanceOfflineAlert() {
  const { instances, current } = useInstanceChoice()
  const navigate = useNavigate()
  if (instances === undefined || current?.healthy) {
    return null
  }

  if (current?.process?.state === "starting") {
    return (
      <Alert>
        <LoaderIcon className="animate-spin" />
        <AlertTitle>Starting {current.id}…</AlertTitle>
        <AlertDescription>Pages load as soon as it answers.</AlertDescription>
      </Alert>
    )
  }

  const lastRun = current?.process?.state === "exited" ? current.process.error : undefined
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle>
        {current ? `${current.id} isn't answering` : "No instance is running"}
      </AlertTitle>
      <AlertDescription>
        <p>Start one here, or start AWS Emulator yourself; Slipwork finds it on its own.</p>
        {lastRun && <p className="font-mono text-xs">Last run: {lastRun}</p>}
      </AlertDescription>
      <AlertAction className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => navigate({ to: "/instances" })}>
          Instances
        </Button>
        <StartInstanceDialog />
      </AlertAction>
    </Alert>
  )
}
