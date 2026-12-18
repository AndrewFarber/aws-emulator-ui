import { SendIcon } from "lucide-react"
import { useState } from "react"

import { usePutTraceSegments } from "@/api/xray/queries"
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
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { testTraceDocument } from "./segments"

/** Builds one segment document from a few fields and sends it with PutTraceSegments. */
export function SendTraceDialog({ instance }: { instance: string }) {
  const [open, setOpen] = useState(false)
  const [service, setService] = useState("")
  const [duration, setDuration] = useState("250")
  const [method, setMethod] = useState("")
  const [url, setUrl] = useState("")
  const [status, setStatus] = useState("")
  const [error, setError] = useState(false)
  const [subsegment, setSubsegment] = useState("")
  const put = usePutTraceSegments(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setService("")
      setDuration("250")
      setMethod("")
      setUrl("")
      setStatus("")
      setError(false)
      setSubsegment("")
      put.reset()
    }
  }

  const durationMs = Number(duration)
  const canSend = service.trim() !== "" && durationMs > 0 && !put.isPending

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const { traceId, document } = testTraceDocument(
      {
        service: service.trim(),
        durationMs,
        method: method.trim() || undefined,
        url: url.trim() || undefined,
        status: status ? Number(status) : undefined,
        error,
        subsegment: subsegment.trim() || undefined,
      },
      Date.now(),
    )
    try {
      await put.mutateAsync([document])
    } catch {
      return // shown under the form
    }
    toast.success(`Sent trace ${traceId}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <SendIcon data-icon="inline-start" />
        Send a test trace
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Send a test trace</DialogTitle>
            <DialogDescription>
              One segment, ending now, sent with PutTraceSegments. In {instance} only; nothing
              reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="trace-service">Service name</FieldLabel>
            <Input
              id="trace-service"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="e.g. checkout"
              value={service}
              onValueChange={(value) => setService(value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="trace-duration">Duration (milliseconds)</FieldLabel>
            <Input
              id="trace-duration"
              type="number"
              min={1}
              required
              className="w-32"
              value={duration}
              onValueChange={(value) => setDuration(value)}
            />
          </Field>
          <div className="grid grid-cols-[8rem_1fr] gap-3">
            <Field>
              <FieldLabel htmlFor="trace-method">HTTP method</FieldLabel>
              <Input
                id="trace-method"
                autoComplete="off"
                placeholder="GET"
                value={method}
                onValueChange={(value) => setMethod(value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="trace-url">URL</FieldLabel>
              <Input
                id="trace-url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://example.com/cart"
                value={url}
                onValueChange={(value) => setUrl(value)}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="trace-status">Response status</FieldLabel>
            <Input
              id="trace-status"
              type="number"
              min={100}
              max={599}
              className="w-32"
              placeholder="200"
              value={status}
              onValueChange={(value) => setStatus(value)}
            />
            <FieldDescription>
              Optional. 5xx marks the trace a fault, 4xx an error, and 429 a throttle too.
            </FieldDescription>
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch aria-label="Error" checked={error} onCheckedChange={setError} />
            <span>Mark it an error, whatever the status</span>
          </div>
          <Field>
            <FieldLabel htmlFor="trace-subsegment">Subsegment name</FieldLabel>
            <Input
              id="trace-subsegment"
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. database"
              value={subsegment}
              onValueChange={(value) => setSubsegment(value)}
            />
            <FieldDescription>Optional. One call inside the segment.</FieldDescription>
          </Field>
          {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!canSend}>
              {put.isPending ? "Sending…" : "Send"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
