import { useNavigate } from "@tanstack/react-router"
import { PlayIcon, ScrollTextIcon } from "lucide-react"
import { useId, useState } from "react"

import { EngineError } from "@/api/client"
import { useLogGroups } from "@/api/cloudwatchlogs/queries"
import { type LambdaFunction, lambdaIsSettling } from "@/api/lambda/client"
import { useFunctionAliases, useFunctionVersions, useInvokeFunction } from "@/api/lambda/queries"
import { useInstanceChoice } from "@/components/instance-provider"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"
import { eventTemplates, readReport } from "./test-events"

/** The event a test starts with. */
const defaultEvent = `{
  "hello": "world"
}`

/** The qualifier that invokes the function's current code and settings. */
const latest = "$LATEST"

/** Why an event isn't valid JSON, or undefined when it is. */
function jsonError(text: string): string | undefined {
  try {
    JSON.parse(text)
    return undefined
  } catch (err) {
    return errorMessage(err)
  }
}

/** Text pretty-printed when it's JSON, as it is otherwise. */
function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/**
 * Invokes the function with an event, as a person tests it in the Lambda
 * console: the status code, the error if it failed, the response payload and
 * the tail of the log the invocation wrote.
 */
export function TestFunction({ instance, fn }: { instance: string; fn: LambdaFunction }) {
  const eventId = useId()
  const [event, setEvent] = useState(defaultEvent)
  const [qualifier, setQualifier] = useState(latest)
  const [eventError, setEventError] = useState<string | undefined>()
  const invoke = useInvokeFunction(instance, fn.name)
  const logGroups = useLogGroups(instance, fn.logGroup)
  const { current } = useInstanceChoice()
  // The function's ARN names its account: arn:aws:lambda:<region>:<account>:function:<name>.
  const place = { region: current?.region ?? "us-east-1", account: fn.arn.split(":")[4] ?? "" }
  const report = invoke.data?.logTail ? readReport(invoke.data.logTail) : undefined

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = jsonError(event)
    setEventError(problem)
    if (problem) return
    await invoke.mutateAsync({ event, qualifier }).catch(() => undefined)
    // The first invocation may have created the log group.
    void logGroups.refetch()
  }

  const settling = lambdaIsSettling(fn)
  const logGroupExists = logGroups.data?.some((g) => g.name === fn.logGroup) ?? false

  return (
    <section aria-labelledby="test-title" className="flex flex-col gap-4">
      <h2 id="test-title" className="sr-only">
        Test
      </h2>
      {fn.packageType === "Image" && (
        <Alert>
          <AlertTitle>Container images can't be invoked here</AlertTitle>
          <AlertDescription>
            AWS Emulator runs only Python and Node.js .zip code, in its own process; it doesn't run
            container images, with or without Docker. The call below fails with
            InvalidRuntimeException.
          </AlertDescription>
        </Alert>
      )}
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field data-invalid={eventError ? true : undefined}>
          <FieldLabel htmlFor={eventId}>Event JSON</FieldLabel>
          <Textarea
            id={eventId}
            spellCheck={false}
            className="max-h-72 min-h-28 font-mono text-xs"
            value={event}
            onChange={(e) => setEvent(e.target.value)}
            aria-invalid={eventError ? true : undefined}
          />
          {eventError && <FieldError>Not valid JSON: {eventError}</FieldError>}
        </Field>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Start from:</span>
          {eventTemplates.map((t) => (
            <Button
              key={t.id}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setEvent(t.event(place))
                setEventError(undefined)
              }}
            >
              {t.label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <QualifierSelect
            instance={instance}
            name={fn.name}
            value={qualifier}
            onChange={setQualifier}
          />
          <Button type="submit" disabled={settling || invoke.isPending}>
            <PlayIcon data-icon="inline-start" />
            {invoke.isPending ? "Running…" : "Run test"}
          </Button>
          <LogGroupButton logGroup={fn.logGroup} exists={logGroupExists} />
        </div>
        {settling && (
          <p className="text-sm text-muted-foreground">
            The function is being created or updated; it can be invoked once that's done.
          </p>
        )}
        {!logGroupExists && logGroups.isSuccess && (
          <p className="text-sm text-muted-foreground">
            No log group {fn.logGroup} yet. Lambda writes one only when the function's role may
            write to CloudWatch Logs (for example with AWSLambdaBasicExecutionRole).
          </p>
        )}
      </form>
      {invoke.isError && <InvokeError error={invoke.error} />}
      {invoke.data && (
        <div className="flex flex-col gap-3" aria-live="polite">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={invoke.data.functionError ? "destructive" : "outline"}>
              Status {invoke.data.statusCode}
            </Badge>
            {invoke.data.executedVersion && (
              <span className="text-muted-foreground">Version {invoke.data.executedVersion}</span>
            )}
          </p>
          {report && (
            <dl
              aria-label="Invocation report"
              className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4"
            >
              <div>
                <dt className="text-muted-foreground">Duration</dt>
                <dd className="tabular-nums">{report.durationMs} ms</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Billed</dt>
                <dd className="tabular-nums">{report.billedMs} ms</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Memory used</dt>
                <dd className="tabular-nums">
                  {report.maxMemoryMb} of {report.memoryMb} MB
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Cold start</dt>
                <dd className="tabular-nums">
                  {report.initMs === undefined ? "No" : `Init ${report.initMs} ms`}
                </dd>
              </div>
            </dl>
          )}
          {invoke.data.functionError && (
            <Alert variant="destructive">
              <AlertTitle>The function failed ({invoke.data.functionError})</AlertTitle>
              <AlertDescription>
                The call succeeded, but the handler raised an error; the payload below describes it.
              </AlertDescription>
            </Alert>
          )}
          <Output label="Response payload" value={prettyJson(invoke.data.payload)} />
          {invoke.data.logTail !== undefined && (
            <Output label="Log output (the last 4 KB)" value={invoke.data.logTail} />
          )}
        </div>
      )}
    </section>
  )
}

/** Picks what to invoke: $LATEST, a published version, or an alias. */
function QualifierSelect({
  instance,
  name,
  value,
  onChange,
}: {
  instance: string
  name: string
  value: string
  onChange: (qualifier: string) => void
}) {
  const versions = useFunctionVersions(instance, name)
  const aliases = useFunctionAliases(instance, name)
  const published = (versions.data ?? []).filter((v) => v.version !== latest)
  const options = [
    { value: latest, label: latest },
    ...published.map((v) => ({ value: v.version, label: `Version ${v.version}` })),
    ...(aliases.data ?? []).map((a) => ({ value: a.name, label: `Alias ${a.name}` })),
  ]

  return (
    <Field className="w-48">
      <FieldLabel>Invoke</FieldLabel>
      <Select
        items={options}
        value={value}
        onValueChange={(next) => onChange((next as string | null) ?? latest)}
      >
        <SelectTrigger aria-label="Version or alias to invoke" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value} label={o.label}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

/** Opens the function's CloudWatch Logs group, once Lambda has created it. */
function LogGroupButton({ logGroup, exists }: { logGroup: string; exists: boolean }) {
  const navigate = useNavigate()
  return (
    <Button
      type="button"
      variant="outline"
      disabled={!exists}
      onClick={() => navigate({ to: "/cloudwatchlogs/$group", params: { group: logGroup } })}
    >
      <ScrollTextIcon data-icon="inline-start" />
      Open log group
    </Button>
  )
}

/** A refused invocation: the instance's message and error code. */
function InvokeError({ error }: { error: unknown }) {
  const code = error instanceof EngineError ? error.code : undefined
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn't invoke the function</AlertTitle>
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
