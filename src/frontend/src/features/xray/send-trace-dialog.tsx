import { ChevronDownIcon, SendIcon } from "lucide-react"
import { useState } from "react"

import type { RejectedSegment } from "@/api/xray/client"
import { usePutTraceDocuments, usePutTraceSegments } from "@/api/xray/queries"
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
// Follow-up: share S3's pairs editor from components/ rather than importing it from S3.
import { PairsEditor } from "@/features/s3/pairs-editor"
import { errorMessage } from "@/lib/format"
import {
  acceptedTraceIds,
  pastedDocuments,
  type TestTrace,
  testTraceDocuments,
  testTracePresets,
} from "./segments"

/**
 * Sends a test trace with PutTraceSegments: built from a few fields (or a
 * preset), or segment documents pasted as they are, listing any X-Ray rejects.
 */
export function SendTraceDialog({
  instance,
  onOpen,
}: {
  instance: string
  /** Opens a trace that was sent. */
  onOpen: (trace: string) => void
}) {
  const [open, setOpen] = useState(false)
  // Keyed by each opening, so the forms start over.
  const [opening, setOpening] = useState(0)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) setOpening(opening + 1)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <SendIcon data-icon="inline-start" />
        Send a test trace
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Send a test trace</DialogTitle>
          <DialogDescription>
            Segments ending now, sent with PutTraceSegments. In {instance} only; nothing reaches
            real AWS.
          </DialogDescription>
        </DialogHeader>
        <Tabs key={opening} defaultValue="build">
          <TabsList aria-label="How to send">
            <TabsTrigger value="build">Build a trace</TabsTrigger>
            <TabsTrigger value="paste">Paste documents</TabsTrigger>
          </TabsList>
          <TabsContent value="build" className="pt-3">
            <BuildForm instance={instance} onSent={() => setOpen(false)} />
          </TabsContent>
          <TabsContent value="paste" className="pt-3">
            <PasteForm
              instance={instance}
              onOpen={(trace) => {
                setOpen(false)
                onOpen(trace)
              }}
            />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

/** The build form's fields, as typed. */
type BuildFields = {
  service: string
  duration: string
  method: string
  url: string
  status: string
  error: boolean
  subsegment: string
  downstream: string
  user: string
  annotations: { key: string; value: string }[]
  exception: string
  inProgress: boolean
}

const emptyFields: BuildFields = {
  service: "",
  duration: "250",
  method: "",
  url: "",
  status: "",
  error: false,
  subsegment: "",
  downstream: "",
  user: "",
  annotations: [],
  exception: "",
  inProgress: false,
}

/** A preset's trace as the form's fields. */
function presetFields(trace: TestTrace): BuildFields {
  return {
    service: trace.service,
    duration: String(trace.durationMs),
    method: trace.method ?? "",
    url: trace.url ?? "",
    status: trace.status === undefined ? "" : String(trace.status),
    error: trace.error,
    subsegment: trace.subsegment ?? "",
    downstream: trace.downstream ?? "",
    user: trace.user ?? "",
    annotations: trace.annotations ?? [],
    exception: trace.exception ?? "",
    inProgress: trace.inProgress ?? false,
  }
}

/** The form's fields as a test trace; an empty optional field is left out. */
function testTrace(fields: BuildFields): TestTrace {
  return {
    service: fields.service.trim(),
    durationMs: Number(fields.duration),
    method: fields.method.trim() || undefined,
    url: fields.url.trim() || undefined,
    status: fields.status ? Number(fields.status) : undefined,
    error: fields.error,
    subsegment: fields.subsegment.trim() || undefined,
    downstream: fields.downstream.trim() || undefined,
    user: fields.user.trim() || undefined,
    annotations: fields.annotations,
    exception: fields.exception.trim() || undefined,
    inProgress: fields.inProgress,
  }
}

/** Builds a test trace from a few fields and sends it. */
function BuildForm({ instance, onSent }: { instance: string; onSent: () => void }) {
  const [fields, setFields] = useState<BuildFields>(emptyFields)
  const put = usePutTraceSegments(instance)
  const set = (change: Partial<BuildFields>) => setFields({ ...fields, ...change })

  const durationMs = Number(fields.duration)
  const canSend = fields.service.trim() !== "" && durationMs > 0 && !put.isPending

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const { traceId, documents } = testTraceDocuments(testTrace(fields), Date.now())
    try {
      await put.mutateAsync(documents)
    } catch {
      return // shown under the form
    }
    toast.success(`Sent trace ${traceId}`)
    onSent()
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="self-start" />}>
          Start from a preset
          <ChevronDownIcon data-icon="inline-end" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {testTracePresets.map((preset) => (
            <DropdownMenuItem
              key={preset.value}
              onSelect={() => {
                setFields(presetFields(preset.trace))
                put.reset()
              }}
            >
              {preset.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="grid grid-cols-[1fr_10rem] gap-3">
        <Field>
          <FieldLabel htmlFor="trace-service">Service name</FieldLabel>
          <Input
            id="trace-service"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            required
            placeholder="e.g. checkout"
            value={fields.service}
            onValueChange={(value) => set({ service: value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="trace-duration">Duration (milliseconds)</FieldLabel>
          <Input
            id="trace-duration"
            type="number"
            min={1}
            required
            value={fields.duration}
            onValueChange={(value) => set({ duration: value })}
          />
        </Field>
      </div>
      <div className="grid grid-cols-[6rem_1fr_6rem] gap-3">
        <Field>
          <FieldLabel htmlFor="trace-method">HTTP method</FieldLabel>
          <Input
            id="trace-method"
            autoComplete="off"
            placeholder="GET"
            value={fields.method}
            onValueChange={(value) => set({ method: value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="trace-url">URL</FieldLabel>
          <Input
            id="trace-url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://example.com/cart"
            value={fields.url}
            onValueChange={(value) => set({ url: value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="trace-status">Response status</FieldLabel>
          <Input
            id="trace-status"
            type="number"
            min={100}
            max={599}
            placeholder="200"
            value={fields.status}
            onValueChange={(value) => set({ status: value })}
          />
        </Field>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        A status is optional. 5xx marks the trace a fault, 4xx an error, and 429 a throttle too.
      </p>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Error"
          checked={fields.error}
          onCheckedChange={(v) => set({ error: v })}
        />
        <span>Mark it an error, whatever the status</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor="trace-subsegment">Subsegment name</FieldLabel>
          <Input
            id="trace-subsegment"
            autoComplete="off"
            spellCheck={false}
            placeholder="e.g. database"
            value={fields.subsegment}
            onValueChange={(value) => set({ subsegment: value })}
          />
          <FieldDescription>Optional. One call inside the segment.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="trace-downstream">Downstream service</FieldLabel>
          <Input
            id="trace-downstream"
            autoComplete="off"
            spellCheck={false}
            placeholder="e.g. payments"
            value={fields.downstream}
            onValueChange={(value) => set({ downstream: value })}
          />
          <FieldDescription>
            Optional. The service that call reaches, with a segment of its own.
          </FieldDescription>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor="trace-user">User</FieldLabel>
          <Input
            id="trace-user"
            autoComplete="off"
            spellCheck={false}
            placeholder="e.g. alice"
            value={fields.user}
            onValueChange={(value) => set({ user: value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="trace-exception">Exception message</FieldLabel>
          <Input
            id="trace-exception"
            autoComplete="off"
            placeholder="e.g. Card declined"
            value={fields.exception}
            onValueChange={(value) => set({ exception: value })}
          />
          <FieldDescription>
            Optional. Recorded where the trace is deepest, as a fault.
          </FieldDescription>
        </Field>
      </div>
      <Field>
        <FieldLabel>Annotations</FieldLabel>
        <PairsEditor
          pairs={fields.annotations}
          onChange={(annotations) => set({ annotations })}
          what="annotation"
        />
        <FieldDescription>
          On the entry segment, for filters such as annotation[customer] = "a1". true, false and
          numbers keep their type.
        </FieldDescription>
      </Field>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="In progress"
          checked={fields.inProgress}
          onCheckedChange={(v) => set({ inProgress: v })}
        />
        <span>Leave it in progress, with no end time yet</span>
      </div>
      {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
      <DialogFooter>
        <Button type="submit" disabled={!canSend}>
          {put.isPending ? "Sending…" : "Send"}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** The shape of a segment document, for the paste field's placeholder. */
const documentExample =
  '{"name":"checkout","id":"…","trace_id":"1-…","start_time":…,"end_time":…}'

/** Sends pasted segment documents as they are, then lists what X-Ray rejected and why. */
function PasteForm({ instance, onOpen }: { instance: string; onOpen: (trace: string) => void }) {
  const [text, setText] = useState("")
  const [result, setResult] = useState<
    { rejected: RejectedSegment[]; traces: string[] } | undefined
  >(undefined)
  const put = usePutTraceDocuments(instance)
  const parsed = pastedDocuments(text)
  const problem = text.trim() !== "" && "problem" in parsed ? parsed.problem : undefined

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!("documents" in parsed)) return
    let rejected: RejectedSegment[]
    try {
      rejected = await put.mutateAsync(parsed.documents)
    } catch {
      return // shown under the form
    }
    const rejectedIds = rejected.map((r) => r.id)
    const traces = acceptedTraceIds(parsed.documents, rejectedIds)
    setResult({ rejected, traces })
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field data-invalid={problem ? true : undefined}>
        <FieldLabel htmlFor="trace-documents">Segment documents</FieldLabel>
        <Textarea
          id="trace-documents"
          spellCheck={false}
          className="max-h-80 min-h-40 font-mono text-xs"
          placeholder={documentExample}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setResult(undefined)
          }}
          aria-invalid={problem ? true : undefined}
        />
        <FieldDescription>
          A JSON array of documents, or one document per line. Each is sent as typed, so X-Ray
          says which it rejects.
        </FieldDescription>
        {problem && <FieldError>{problem}</FieldError>}
      </Field>
      {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
      {result && <PasteResult result={result} onOpen={onOpen} />}
      <DialogFooter>
        <Button type="submit" disabled={!("documents" in parsed) || put.isPending}>
          {put.isPending ? "Sending…" : "Send documents"}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** What X-Ray did with pasted documents: each rejection's reason, and the traces it took. */
function PasteResult({
  result,
  onOpen,
}: {
  result: { rejected: RejectedSegment[]; traces: string[] }
  onOpen: (trace: string) => void
}) {
  return (
    <div className="flex flex-col gap-2 text-sm" aria-live="polite">
      {result.rejected.length === 0 ? (
        <p>X-Ray took every document.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {result.rejected.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rejected IDs can repeat or be empty
            <li key={i} className="text-destructive">
              Rejected {r.id ? <span className="font-mono">{r.id}</span> : "a document"}: {r.code}
              {r.message && ` (${r.message})`}
            </li>
          ))}
        </ul>
      )}
      {result.traces.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="text-muted-foreground">Open:</span>
          {result.traces.map((trace) => (
            <Button
              key={trace}
              variant="link"
              size="sm"
              className="h-auto px-0 font-mono text-xs"
              onClick={() => onOpen(trace)}
            >
              {trace}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
