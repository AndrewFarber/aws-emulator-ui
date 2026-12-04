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

/** The product Slipwork can start an instance of, if there is one. */
function useManageableProduct() {
  const hello = useHello()
  return hello.data?.products?.find((p) => p.canManage)
}

/** A button that opens the dialog to start a managed instance. */
export function StartInstanceButton({ size = "sm" }: { size?: "sm" | "default" }) {
  const product = useManageableProduct()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size={size} disabled={!product} onClick={() => setOpen(true)}>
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
  const product = useManageableProduct()

  // Suggest a free port each time the dialog opens.
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setPort(String(suggestedPort(instances)))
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
