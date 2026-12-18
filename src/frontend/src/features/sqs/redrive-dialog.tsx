import { UndoIcon } from "lucide-react"
import { useId, useState } from "react"

import type { Queue, QueueState } from "@/api/sqs/client"
import { useQueues, useStartRedrive } from "@/api/sqs/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The suffix SQS requires on a FIFO queue's name. */
const fifoSuffix = ".fifo"

/** The fastest a redrive may move messages, as SQS allows. */
const maxVelocity = 500

/**
 * Redrives a dead-letter queue (a message move task): its messages go back to
 * the queues they came from, or to one queue of the same type, at SQS's pace
 * or at most so many a second. It moves messages, so the dialog is the
 * confirmation, and agents leave it to a person.
 */
export function RedriveDialog({
  instance,
  queue,
  state,
  sources,
}: {
  instance: string
  queue: string
  state: QueueState
  sources: Queue[]
}) {
  const velocityId = useId()
  const [open, setOpen] = useState(false)
  const [toSources, setToSources] = useState(true)
  const [destination, setDestination] = useState("")
  const [limited, setLimited] = useState(false)
  const [velocity, setVelocity] = useState("100")
  const queues = useQueues(instance)
  const start = useStartRedrive(instance)

  const candidates = (queues.data ?? []).filter(
    (q) => q.name !== queue && q.name.endsWith(fifoSuffix) === state.fifo,
  )
  const perSecond = Number(velocity)
  const velocityInRange = Number.isInteger(perSecond) && perSecond >= 1 && perSecond <= maxVelocity
  const velocityValid = !limited || velocityInRange
  const ready = (toSources || destination !== "") && velocityValid
  const sourceNames = sources.map((s) => s.name).join(", ")
  const destinationLabel = toSources ? sourceNames : destination

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setToSources(true)
      setDestination("")
      setLimited(false)
      setVelocity("100")
      start.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await start.mutateAsync({
        sourceArn: state.arn,
        destination: toSources ? undefined : destination,
        maxPerSecond: limited ? perSecond : undefined,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Redriving ${queue} to ${destinationLabel}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <UndoIcon data-icon="inline-start" />
        Redrive
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Redrive {queue}</DialogTitle>
            <DialogDescription>
              Moves its {state.available} available {state.available === 1 ? "message" : "messages"}{" "}
              out of this queue. Messages already moved stay moved, even if the redrive is
              cancelled.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-3 text-sm">
            <Switch
              aria-label="Redrive to the source queues"
              checked={toSources}
              onCheckedChange={setToSources}
            />
            <span>To the queues they came from ({sourceNames})</span>
          </div>
          {!toSources && (
            <Field>
              <FieldLabel>Queue</FieldLabel>
              <Select
                value={destination}
                onValueChange={(next) => setDestination((next as string | null) ?? "")}
              >
                <SelectTrigger aria-label="Redrive destination" className="w-full">
                  <SelectValue placeholder="Pick a queue" />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map((q) => (
                    <SelectItem key={q.url} value={q.name} label={q.name}>
                      {q.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                {state.fifo ? "A FIFO queue" : "A standard queue"}, like this one.
              </FieldDescription>
            </Field>
          )}
          <div className="flex items-center gap-3 text-sm">
            <Switch
              aria-label="Limit the velocity"
              checked={limited}
              onCheckedChange={setLimited}
            />
            <span>Limit how many messages move a second (otherwise SQS decides)</span>
          </div>
          {limited && (
            <Field className="w-40" data-invalid={!velocityValid || undefined}>
              <FieldLabel htmlFor={velocityId}>Messages a second</FieldLabel>
              <Input
                id={velocityId}
                type="number"
                min={1}
                max={maxVelocity}
                value={velocity}
                onValueChange={(value) => setVelocity(value)}
                aria-invalid={!velocityValid || undefined}
              />
              <FieldDescription>1 to {maxVelocity}.</FieldDescription>
            </Field>
          )}
          {start.isError && <FieldError>{errorMessage(start.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              data-agent-confirm={`Moves messages from queue ${queue} to ${destinationLabel || "a queue"}`}
              disabled={!ready || start.isPending}
            >
              {start.isPending ? "Starting…" : "Redrive messages"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
