import { useNavigate } from "@tanstack/react-router"
import { ChevronDownIcon, PlayIcon, ServerIcon } from "lucide-react"
import { useState } from "react"

import type { InstanceStatus } from "@/api/types"
import { StartInstanceDialog } from "@/components/instance-controls"
import { useInstanceChoice } from "@/components/instance-provider"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { errorMessage } from "@/lib/format"

/** The colour of an instance's status dot. */
function dotClass(instance: InstanceStatus): string {
  const state = instance.process?.state
  if (state === "starting" || state === "stopping") {
    return "bg-amber-500 animate-pulse"
  }
  return instance.healthy ? "bg-emerald-500" : "bg-destructive"
}

/** The release an instance runs, as short words: "1.0.1046", "1.0.1046 assumed". */
function releaseWords(instance: InstanceStatus): string | undefined {
  const version = instance.release.version
  if (!version) {
    return undefined
  }
  return instance.releaseBasis === "known" ? version : `${version} ${instance.releaseBasis}`
}

/** What the instance is doing, when that isn't simply answering. */
function stateWords(instance: InstanceStatus): string | undefined {
  const state = instance.process?.state
  if (state === "starting" || state === "stopping") {
    return `${state}…`
  }
  if (state === "stopped" || state === "exited") {
    return "stopped"
  }
  return instance.healthy ? undefined : "offline"
}

/** The instance's ID with its release and state, joined by dots. */
function instanceWords(instance: InstanceStatus): string {
  const external = instance.ownership === "external" ? "external" : undefined
  return [instance.id, releaseWords(instance), external, stateWords(instance)]
    .filter(Boolean)
    .join(" · ")
}

/**
 * The top bar's instance dropdown: which instance the pages work on, and the
 * way to start or manage instances.
 */
export function InstanceMenu() {
  const { instances, current, choose, error } = useInstanceChoice()
  const navigate = useNavigate()
  const [starting, setStarting] = useState(false)

  let dot = "bg-muted-foreground"
  let label = "Looking for instances…"
  let title: string | undefined
  if (error) {
    dot = "bg-destructive"
    label = "Engine unreachable"
    title = errorMessage(error)
  } else if (current) {
    dot = dotClass(current)
    label = instanceWords(current)
    title = current.error ?? [current.endpoint, current.details?.region].filter(Boolean).join(" · ")
  } else if (instances !== undefined) {
    label = "No instance"
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" title={title} />}>
          <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
          {label}
          <ChevronDownIcon data-icon="inline-end" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-72">
          {instances && instances.length > 0 && (
            <>
              <DropdownMenuRadioGroup value={current?.id} onValueChange={choose}>
                <DropdownMenuLabel>Instances</DropdownMenuLabel>
                {instances.map((instance) => (
                  <DropdownMenuRadioItem key={instance.id} value={instance.id} closeOnSelect>
                    <span
                      aria-hidden="true"
                      className={`size-2 rounded-full ${dotClass(instance)}`}
                    />
                    {instanceWords(instance)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem onSelect={() => setStarting(true)}>
            <PlayIcon />
            Start an instance…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate({ to: "/instances" })}>
            <ServerIcon />
            Manage instances
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <StartInstanceDialog open={starting} onOpenChange={setStarting} />
    </>
  )
}
