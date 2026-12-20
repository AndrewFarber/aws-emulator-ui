import { PlayIcon } from "lucide-react"
import { useId, useState } from "react"
import { EngineError } from "@/api/client"
import { type DistributionFunctionEvent, distributionFunctionEvents } from "@/api/cloudfront/client"
import type { CfFunctionDetails, CfFunctionStage } from "@/api/cloudfront-functions/client"
import { useTestCfFunction } from "@/api/cloudfront-functions/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"
import { buildTestEvent, httpMethods, initialTestEventForm, type TestEventForm } from "./test-event"

/** How the event is written: with the form, or as raw JSON. */
type EventInput = "form" | "json"

/** Why text isn't valid JSON, or undefined when it is. */
function jsonError(text: string): string | undefined {
  try {
    JSON.parse(text)
    return undefined
  } catch (err) {
    return errorMessage(err)
  }
}

/**
 * Runs the function over a test event, as the CloudFront console's Test tab
 * does: the event the function returned, the share of its time budget it used,
 * what it logged, and the error it raised.
 */
export function TestFunction({ instance, fn }: { instance: string; fn: CfFunctionDetails }) {
  const [input, setInput] = useState<EventInput>("form")
  const [form, setForm] = useState<TestEventForm>(initialTestEventForm)
  const [json, setJson] = useState(buildTestEvent(initialTestEventForm))
  const [jsonProblem, setJsonProblem] = useState<string | undefined>()
  const [stage, setStage] = useState<CfFunctionStage>("DEVELOPMENT")
  const test = useTestCfFunction(instance, fn.name)

  // Switching to JSON starts from the event the form describes.
  function onInputChange(next: EventInput) {
    if (next === "json") setJson(buildTestEvent(form))
    setInput(next)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const event = input === "form" ? buildTestEvent(form) : json
    const problem = jsonError(event)
    setJsonProblem(problem)
    if (problem) return
    await test.mutateAsync({ stage, event }).catch(() => undefined)
  }

  return (
    <section aria-labelledby="cf-test-title" className="flex flex-col gap-4">
      <h2 id="cf-test-title" className="sr-only">
        Test
      </h2>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Tabs value={input} onValueChange={(next) => onInputChange(next as EventInput)}>
          <TabsList aria-label="Event input">
            <TabsTrigger value="form">Form</TabsTrigger>
            <TabsTrigger value="json">JSON</TabsTrigger>
          </TabsList>
          <TabsContent value="form" className="pt-3">
            <EventFormFields form={form} onChange={setForm} />
          </TabsContent>
          <TabsContent value="json" className="pt-3">
            <Field data-invalid={jsonProblem ? true : undefined}>
              <FieldLabel htmlFor="cf-test-event-json">Event JSON</FieldLabel>
              <Textarea
                id="cf-test-event-json"
                spellCheck={false}
                className="max-h-80 min-h-40 font-mono text-xs"
                value={json}
                onChange={(e) => setJson(e.target.value)}
                aria-invalid={jsonProblem ? true : undefined}
              />
              {jsonProblem && <FieldError>Not valid JSON: {jsonProblem}</FieldError>}
            </Field>
          </TabsContent>
        </Tabs>
        <div className="flex flex-wrap items-end gap-3">
          <StageSelect value={stage} onChange={setStage} published={fn.live !== undefined} />
          <Button type="submit" disabled={test.isPending}>
            <PlayIcon data-icon="inline-start" />
            {test.isPending ? "Running…" : "Run test"}
          </Button>
        </div>
      </form>
      {test.isError && <TestError error={test.error} />}
      {test.data && (
        <div className="flex flex-col gap-3" aria-live="polite">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={test.data.errorMessage ? "destructive" : "outline"}>
              {test.data.errorMessage ? "Failed" : "Succeeded"}
            </Badge>
            {test.data.computeUtilization !== undefined && (
              <span className="text-muted-foreground">
                Compute utilization {test.data.computeUtilization}
              </span>
            )}
          </p>
          {test.data.errorMessage && (
            <Alert variant="destructive">
              <AlertTitle>The function failed</AlertTitle>
              <AlertDescription>{test.data.errorMessage}</AlertDescription>
            </Alert>
          )}
          <Output label="Function output" value={test.data.output} />
          <Output label="Execution logs" value={test.data.logs.join("\n")} />
        </div>
      )}
    </section>
  )
}

/** The form that describes a viewer request (and response). */
function EventFormFields({
  form,
  onChange,
}: {
  form: TestEventForm
  onChange: (form: TestEventForm) => void
}) {
  const uriId = useId()
  const querystringId = useId()
  const headersId = useId()
  const statusId = useId()

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field>
        <FieldLabel>Event type</FieldLabel>
        <Select
          value={form.eventType}
          onValueChange={(next) =>
            onChange({
              ...form,
              eventType: (next as DistributionFunctionEvent | null) ?? form.eventType,
            })
          }
        >
          <SelectTrigger aria-label="Event type" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {distributionFunctionEvents.map((t) => (
              <SelectItem key={t} value={t} label={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel>Method</FieldLabel>
        <Select
          value={form.method}
          onValueChange={(next) => onChange({ ...form, method: (next as string | null) ?? "GET" })}
        >
          <SelectTrigger aria-label="Method" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {httpMethods.map((m) => (
              <SelectItem key={m} value={m} label={m}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel htmlFor={uriId}>URI</FieldLabel>
        <Input
          id={uriId}
          autoComplete="off"
          spellCheck={false}
          value={form.uri}
          onValueChange={(uri) => onChange({ ...form, uri })}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={querystringId}>Query string</FieldLabel>
        <Input
          id={querystringId}
          autoComplete="off"
          spellCheck={false}
          placeholder="a=1&b=2"
          value={form.querystring}
          onValueChange={(querystring) => onChange({ ...form, querystring })}
        />
      </Field>
      <Field className="sm:col-span-2">
        <FieldLabel htmlFor={headersId}>Headers</FieldLabel>
        <Textarea
          id={headersId}
          spellCheck={false}
          className="min-h-20 font-mono text-xs"
          value={form.headers}
          onChange={(e) => onChange({ ...form, headers: e.target.value })}
        />
        <FieldDescription>One "name: value" per line.</FieldDescription>
      </Field>
      {form.eventType === "viewer-response" && (
        <Field>
          <FieldLabel htmlFor={statusId}>Response status code</FieldLabel>
          <Input
            id={statusId}
            inputMode="numeric"
            value={form.statusCode}
            onValueChange={(statusCode) => onChange({ ...form, statusCode })}
          />
        </Field>
      )}
    </div>
  )
}

/** Picks the stage to test; LIVE only once the function is published. */
function StageSelect({
  value,
  onChange,
  published,
}: {
  value: CfFunctionStage
  onChange: (stage: CfFunctionStage) => void
  published: boolean
}) {
  return (
    <Field className="w-48">
      <FieldLabel>Stage</FieldLabel>
      <Select
        value={value}
        onValueChange={(next) => onChange((next as CfFunctionStage | null) ?? value)}
      >
        <SelectTrigger aria-label="Stage to test" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="DEVELOPMENT" label="DEVELOPMENT">
            DEVELOPMENT
          </SelectItem>
          <SelectItem value="LIVE" label="LIVE" disabled={!published}>
            LIVE
          </SelectItem>
        </SelectContent>
      </Select>
    </Field>
  )
}

/** A refused test: the instance's message and error code. */
function TestError({ error }: { error: unknown }) {
  const code = error instanceof EngineError ? error.code : undefined
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn't test the function</AlertTitle>
      <AlertDescription>
        {errorMessage(error)}
        {code && ` (${code})`}
      </AlertDescription>
    </Alert>
  )
}

/** A result, selectable for copying. */
function Output({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <pre className="max-h-80 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap break-all">
        {value || "(empty)"}
      </pre>
    </div>
  )
}
