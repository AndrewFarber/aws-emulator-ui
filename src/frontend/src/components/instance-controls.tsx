import { PlayIcon, SquareIcon } from "lucide-react"
import { useState } from "react"

import { useHello, useStartInstance, useStopInstance } from "@/api/queries"
import type { InstanceStatus } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { useInstanceChoice } from "@/components/instance-provider"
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
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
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

/** Starts a managed instance on a port the person picks. */
export function StartInstanceDialog({ size = "sm" }: { size?: "sm" | "default" }) {
  const { instances, choose } = useInstanceChoice()
  const hello = useHello()
  const start = useStartInstance()
  const [open, setOpen] = useState(false)
  const [port, setPort] = useState("")

  const product = hello.data?.products?.find((p) => p.canManage)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setPort(String(suggestedPort(instances)))
    } else {
      start.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!product) return
    try {
      const started = await start.mutateAsync({ product: product.product, port: Number(port) })
      choose(started.id)
    } catch {
      return // shown under the field
    }
    toast.success(`Started ${product.name} on port ${port}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button size={size} disabled={!product} />}>
        <PlayIcon data-icon="inline-start" />
        Start instance
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Start {product?.name ?? "an instance"}</DialogTitle>
            <DialogDescription>
              It runs until you stop it or quit Slipwork. Its state lives in memory.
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
          <DialogFooter>
            <Button type="submit" disabled={start.isPending || !/^\d+$/.test(port)}>
              {start.isPending ? "Starting…" : "Start"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Stops a managed instance, after asking: its state is lost. */
export function StopInstanceButton({ instance }: { instance: InstanceStatus }) {
  const stop = useStopInstance()
  return (
    <ConfirmButton
      trigger={<Button variant="outline" size="sm" />}
      title={`Stop ${instance.id}?`}
      description="It keeps its resources in memory: buckets, objects and everything else in it are lost."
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
