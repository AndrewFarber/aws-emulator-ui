import { PencilIcon } from "lucide-react"
import { useState } from "react"

import type { TrailDetails } from "@/api/cloudtrail/client"
import { useEventSelectors, useInsightTypes, usePutEventSelectors } from "@/api/cloudtrail/queries"
import {
  type BasicSelector,
  parseAdvancedSelectors,
  type ReadWrite,
  type RecordedEvents,
  readWriteLabel,
  type SelectorForm,
  selectorFormOf,
  toEventSelectors,
} from "@/api/cloudtrail/selectors"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { insightLabel } from "./labels"

const readWriteChoices: ReadWrite[] = ["All", "ReadOnly", "WriteOnly"]

/** What the trail records: its event selectors, and its Insights (shown, not set here). */
export function TrailEventsRecorded({
  instance,
  trail,
}: {
  instance: string
  trail: TrailDetails
}) {
  const selectors = useEventSelectors(instance, trail.name)
  const insights = useInsightTypes(instance, trail.name)

  let body: React.ReactNode
  if (selectors.isPending) {
    body = <Skeleton className="h-16" />
  } else if (selectors.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the event selectors</AlertTitle>
        <AlertDescription>{errorMessage(selectors.error)}</AlertDescription>
      </Alert>
    )
  } else {
    body = <Recorded recorded={selectors.data} />
  }

  let insightText = "…"
  if (insights.isError) {
    insightText = errorMessage(insights.error)
  } else if (insights.data) {
    insightText = insights.data.length > 0 ? insights.data.map(insightLabel).join(", ") : "None"
  }

  return (
    <section aria-labelledby="recorded-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="recorded-title" className="font-heading font-medium">
          Events recorded
        </h2>
        {selectors.data && (
          <EditSelectorsDialog instance={instance} trail={trail} recorded={selectors.data} />
        )}
      </div>
      {body}
      <p className="text-sm">
        <span className="text-muted-foreground">Insights: </span>
        {insightText}
        <span className="text-muted-foreground">
          {" "}
          (set through PutInsightSelectors; AWS needs hours of a baseline before it finds any)
        </span>
      </p>
    </section>
  )
}

function Recorded({ recorded }: { recorded: RecordedEvents }) {
  if (recorded.kind === "advanced") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">Advanced event selectors:</p>
        <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
          {recorded.json}
        </pre>
      </div>
    )
  }
  if (recorded.selectors.length === 0) {
    return <p className="text-sm text-muted-foreground">No event selectors: nothing is recorded.</p>
  }
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {recorded.selectors.map((selector, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: selectors have no ID; the list is replaced whole
        <li key={i}>
          <SelectorSummary selector={selector} />
        </li>
      ))}
    </ul>
  )
}

function SelectorSummary({ selector }: { selector: BasicSelector }) {
  const data = [
    ...selector.s3.map((line) => `S3 ${line === "*" ? "every bucket" : line}`),
    ...selector.lambda.map((line) => `Lambda ${line === "*" ? "every function" : line}`),
    ...selector.other.map((o) => `${o.type} ${o.values.join(", ")}`),
  ]
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
      <dt className="text-muted-foreground">Calls</dt>
      <dd>{readWriteLabel(selector.readWrite)}</dd>
      <dt className="text-muted-foreground">Management events</dt>
      <dd>{selector.management ? "Recorded" : "Not recorded"}</dd>
      <dt className="text-muted-foreground">Data events</dt>
      <dd className="font-mono text-xs leading-5 break-all">
        {data.length > 0 ? data.join("; ") : <span className="font-sans">None</span>}
      </dd>
    </dl>
  )
}

/**
 * Replaces the trail's event selectors: one basic selector from a form, or
 * advanced selectors typed as JSON. Saving replaces every selector the trail has.
 */
function EditSelectorsDialog({
  instance,
  trail,
  recorded,
}: {
  instance: string
  trail: TrailDetails
  recorded: RecordedEvents
}) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<"basic" | "advanced">(recorded.kind)
  const [form, setForm] = useState<SelectorForm>(selectorFormOf(recorded))
  const [advanced, setAdvanced] = useState(recorded.kind === "advanced" ? recorded.json : "")
  const put = usePutEventSelectors(instance, trail.name)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setMode(recorded.kind)
      setForm(selectorFormOf(recorded))
      setAdvanced(recorded.kind === "advanced" ? recorded.json : "")
      put.reset()
    }
  }

  const basic = toEventSelectors(form)
  const parsed = parseAdvancedSelectors(advanced)
  const outcome = mode === "basic" ? basic : parsed
  const problem = "error" in outcome ? outcome.error : undefined

  /** What PutEventSelectors gets: the mode's selectors, or undefined while they're wrong. */
  function chosen() {
    if (mode === "basic") {
      return "selectors" in basic ? { basic: basic.selectors } : undefined
    }
    return "selectors" in parsed ? { advanced: parsed.selectors } : undefined
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const selectors = chosen()
    if (!selectors) {
      return
    }
    try {
      await put.mutateAsync(selectors)
    } catch {
      return // shown under the form
    }
    toast.success(`Saved what trail ${trail.name} records`)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PencilIcon data-icon="inline-start" />
        Edit events recorded
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Events trail {trail.name} records</DialogTitle>
            <DialogDescription>
              Saving replaces every event selector the trail has.
            </DialogDescription>
          </DialogHeader>
          <Tabs
            value={mode}
            onValueChange={(next) => setMode(next === "advanced" ? "advanced" : "basic")}
          >
            <TabsList aria-label="Kind of event selectors">
              <TabsTrigger value="basic">Basic</TabsTrigger>
              <TabsTrigger value="advanced">Advanced (JSON)</TabsTrigger>
            </TabsList>
            <TabsContent value="basic" className="grid gap-4 pt-3">
              <BasicForm form={form} onChange={setForm} />
            </TabsContent>
            <TabsContent value="advanced" className="pt-3">
              <Field>
                <FieldLabel htmlFor="advanced-selectors">Advanced event selectors</FieldLabel>
                <Textarea
                  id="advanced-selectors"
                  spellCheck={false}
                  className="min-h-48 font-mono text-xs"
                  placeholder={
                    '[{"Name": "S3 writes", "FieldSelectors": [\n  {"Field": "eventCategory", "Equals": ["Data"]},\n  {"Field": "resources.type", "Equals": ["AWS::S3::Object"]}\n]}]'
                  }
                  value={advanced}
                  onChange={(e) => setAdvanced(e.target.value)}
                />
                <FieldDescription>
                  A list of selectors as PutEventSelectors takes them: each a Name and its
                  FieldSelectors.
                </FieldDescription>
              </Field>
            </TabsContent>
          </Tabs>
          {/* An empty JSON box is just not filled in yet. */}
          {problem && (mode === "basic" || advanced.trim() !== "") && (
            <FieldError>{problem}</FieldError>
          )}
          {put.error && <FieldError>{errorMessage(put.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || put.isPending}>
              {put.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** One basic selector: which calls, management events, and S3 and Lambda data events. */
function BasicForm({
  form,
  onChange,
}: {
  form: SelectorForm
  onChange: (form: SelectorForm) => void
}) {
  return (
    <>
      <Field>
        <FieldLabel>Calls</FieldLabel>
        <Select
          value={form.readWrite}
          onValueChange={(next) =>
            onChange({ ...form, readWrite: (next as ReadWrite | null) ?? "All" })
          }
        >
          <SelectTrigger aria-label="Calls recorded" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {readWriteChoices.map((choice) => (
              <SelectItem key={choice} value={choice} label={readWriteLabel(choice)}>
                {readWriteLabel(choice)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="flex items-start gap-3 text-sm">
        <Switch
          aria-label="Management events"
          checked={form.management}
          onCheckedChange={(on) => onChange({ ...form, management: on })}
        />
        <span>
          Management events: calls that create, change, read or delete what a service holds
        </span>
      </div>
      <Field>
        <FieldLabel htmlFor="s3-data-events">S3 data events (optional)</FieldLabel>
        <Textarea
          id="s3-data-events"
          spellCheck={false}
          className="min-h-16 font-mono text-xs"
          placeholder={"my-bucket\nmy-bucket/uploads/\n*"}
          value={form.s3}
          onChange={(e) => onChange({ ...form, s3: e.target.value })}
        />
        <FieldDescription>
          Object calls such as GetObject and PutObject: a bucket, bucket/prefix, or * for every
          bucket, one per line.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="lambda-data-events">Lambda data events (optional)</FieldLabel>
        <Textarea
          id="lambda-data-events"
          spellCheck={false}
          className="min-h-16 font-mono text-xs"
          placeholder={"arn:aws:lambda:us-east-1:000000000000:function:my-fn\n*"}
          value={form.lambda}
          onChange={(e) => onChange({ ...form, lambda: e.target.value })}
        />
        <FieldDescription>
          Invoke calls: a function&apos;s ARN, or * for every function.
        </FieldDescription>
      </Field>
    </>
  )
}
