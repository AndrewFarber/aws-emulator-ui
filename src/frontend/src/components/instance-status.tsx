import { useNavigate } from "@tanstack/react-router"
import { CircleAlertIcon, LoaderIcon } from "lucide-react"

import {
  cannotStartText,
  StartInstanceButton,
  useCannotStart,
} from "@/components/instance-controls"
import { useInstanceChoice } from "@/components/instance-provider"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"

/** Shown above every page while there is no healthy instance to work on. */
export function InstanceOfflineAlert() {
  const { instances, current } = useInstanceChoice()
  const navigate = useNavigate()
  const cannotStart = useCannotStart()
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
        {cannotStart ? (
          <p>
            {cannotStartText} Or start AWS Emulator yourself; AWS Emulator UI finds it on its own.
          </p>
        ) : (
          <p>
            Start one here, or start AWS Emulator yourself; AWS Emulator UI finds it on its own.
          </p>
        )}
        {lastRun && <p className="font-mono text-xs">Last run: {lastRun}</p>}
      </AlertDescription>
      <AlertAction className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => navigate({ to: "/instances" })}>
          Instances
        </Button>
        <StartInstanceButton />
      </AlertAction>
    </Alert>
  )
}
