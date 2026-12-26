import { PlayIcon, SquareIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { useHello, useStartInstance, useStopInstance } from "@/api/queries"
import type { InstanceStatus, RunsAs } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { useInstanceChoice } from "@/components/instance-provider"
import { runsAsChoice } from "@/components/runs-as"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** AWS Emulator's usual port, suggested first. */
const defaultPort = 9297

/** The first port from the default up that no known instance uses. */
function suggestedPort(instances: InstanceStatus[] | undefined): number {
  const taken = new Set(instances?.map((i) => i.port))
  let port = defaultPort
  while (taken.has(port)) {
    port++
  }
  return port
}

/**
 * Whether AWS Emulator UI can start an instance here: aws-emulator is
 * installed, or Docker answers, running Linux containers.
 */
function useCanManage() {
  return useHello().data?.canManage === true
}

/**
 * Whether the engine said nothing here can start an instance: no aws-emulator
 * on PATH (none exists for Windows or macOS), and no Docker that answers
 * running Linux containers.
 */
export function useCannotStart() {
  return useHello().data?.canManage === false
}

/** What to install to start instances here; the engine asks again on its own until it can. */
export const cannotStartText =
  "To start an instance here, install Docker Desktop and start it, running Linux containers (its default); on Linux, aws-emulator on your PATH works too."

/** How a managed instance can run here, process first (ontology: a managed instance runs as…). */
function useRunsAs(): RunsAs[] {
  return useHello().data?.runsAs ?? []
}

const runsAsLabels: Record<RunsAs, string> = {
  process: "Process",
  container: "Container (Docker)",
}

const runsAsDescriptions: Record<RunsAs, string> = {
  process: "The aws-emulator on your PATH.",
  container:
    "Docker runs AWS's package of the release this app ships. The first start builds its image: it downloads about 300 MB and takes a few minutes.",
}

/** A button that opens the dialog to start a managed instance. */
export function StartInstanceButton({ size = "sm" }: { size?: "sm" | "default" }) {
  const canManage = useCanManage()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size={size} disabled={!canManage} onClick={() => setOpen(true)}>
        <PlayIcon data-icon="inline-start" />
        Start instance
      </Button>
      <StartInstanceDialog open={open} onOpenChange={setOpen} />
    </>
  )
}

/** Starts a managed instance on a port the person picks; the caller opens it. */
export function StartInstanceDialog({
  open,
  onOpenChange: setOpen,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { instances, choose } = useInstanceChoice()
  const start = useStartInstance()
  const [port, setPort] = useState("")
  const canManage = useCanManage()
  const ways = useRunsAs()
  const [chosen, setChosen] = useState<RunsAs>("process")
  // What the field shows and the start sends: the ways may change while it's open.
  const runsAs = runsAsChoice(chosen, ways)
  const { refetch: askAgain } = useHello()

  // Ask the engine again how this machine can run one: Docker may have
  // started, or stopped, since it last said.
  useEffect(() => {
    if (open) {
      void askAgain()
    }
  }, [open, askAgain])

  // Suggest a free port, and the first way to run, each time the dialog opens.
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setPort(String(suggestedPort(instances)))
      setChosen(ways[0] ?? "process")
    }
  }

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      start.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!canManage) return
    try {
      const started = await start.mutateAsync({ port: Number(port), runsAs })
      choose(started.id)
    } catch {
      return // shown under the field
    }
    toast.success(`Started AWS Emulator on port ${port}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Start AWS Emulator</DialogTitle>
            <DialogDescription>
              It runs until you stop it or quit AWS Emulator UI. Its state lives in memory.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={start.isError || undefined}>
            <FieldLabel htmlFor="instance-port">Port</FieldLabel>
            <Input
              id="instance-port"
              inputMode="numeric"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              aria-invalid={start.isError || undefined}
            />
            {start.isError ? (
              <FieldError>{errorMessage(start.error)}</FieldError>
            ) : (
              <FieldDescription>A port nothing else listens on.</FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel>Runs as</FieldLabel>
            <Select
              value={runsAs}
              disabled={start.isPending}
              onValueChange={(next) => setChosen((next as RunsAs | null) ?? runsAs)}
            >
              <SelectTrigger aria-label="Runs as" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ways.map((way) => (
                  <SelectItem key={way} value={way} label={runsAsLabels[way]}>
                    {runsAsLabels[way]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>{runsAsDescriptions[runsAs]}</FieldDescription>
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={start.isPending || !/^\d+$/.test(port)}>
              {startLabel(start.isPending, runsAs)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The start button's text: a container's first start builds its image, which takes minutes. */
function startLabel(pending: boolean, runsAs: RunsAs): string {
  if (!pending) {
    return "Start"
  }
  return runsAs === "container" ? "Starting… (building the image takes a while)" : "Starting…"
}

/** Stops a managed instance, after asking: its state is lost. */
export function StopInstanceButton({ instance }: { instance: InstanceStatus }) {
  const stop = useStopInstance()
  return (
    <ConfirmButton
      trigger={<Button variant="outline" size="sm" />}
      title={`Stop ${instance.id}?`}
      description="It keeps its state in memory: its buckets, objects and everything else in it are lost."
      confirmLabel="Stop"
      agentConfirm="Stops the instance and loses all its state"
      done={`Stopped ${instance.id}`}
      failed={`Couldn't stop ${instance.id}`}
      onConfirm={() => stop.mutateAsync(instance.id)}
    >
      <SquareIcon data-icon="inline-start" />
      Stop
    </ConfirmButton>
  )
}
