import { useNavigate } from "@tanstack/react-router"
import { PlayIcon } from "lucide-react"
import { useState } from "react"

import type { Method, Resource } from "@/api/apigateway-rest/map"
import {
  useAllowInvoke,
  useInvokeAllowed,
  useResources,
  useStages,
  useTestMethod,
} from "@/api/apigateway-rest/queries"
import {
  curlCommand,
  fillPath,
  pathParameters,
  pathWithQuery,
  queryString,
  stageUrl,
} from "@/api/apigateway-rest/requests"
import { CopyButton } from "@/components/copy-button"
import { useInstanceChoice } from "@/components/instance-provider"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"
import { parseHeaders } from "@/lib/headers"
import { functionArnOf, functionNameOf } from "../apigateway/invoke-permission"

/**
 * An API's resources as a tree, each method a button; the chosen method's
 * integration (and its Lambda permission), and a form that calls it.
 */
export function ResourcesTab({ instance, apiId }: { instance: string; apiId: string }) {
  const resources = useResources(instance, apiId)
  const [chosen, setChosen] = useState<{ resourceId: string; method: string }>()
  if (resources.isPending) return <Skeleton className="h-40" />
  if (resources.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read the resources</AlertTitle>
        <AlertDescription>{errorMessage(resources.error)}</AlertDescription>
      </Alert>
    )
  }
  const withMethods = resources.data.find((r) => r.methods.length > 0)
  const current =
    chosen ??
    (withMethods && { resourceId: withMethods.id, method: withMethods.methods[0].httpMethod })
  const resource = resources.data.find((r) => r.id === current?.resourceId)
  const method = resource?.methods.find((m) => m.httpMethod === current?.method)
  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <ul aria-label="Resources" className="flex flex-col gap-1">
        {resources.data.map((r) => (
          <li
            key={r.id}
            style={{ paddingLeft: `${r.depth * 0.75}rem` }}
            className="flex flex-col gap-1"
          >
            <span className="font-mono text-xs">
              {r.depth === 0 ? "/" : `/${r.path.split("/").at(-1)}`}
            </span>
            {r.methods.length > 0 && (
              <span className="flex flex-wrap gap-1">
                {r.methods.map((m) => (
                  <Button
                    key={m.httpMethod}
                    size="xs"
                    variant={
                      r.id === current?.resourceId && m.httpMethod === current?.method
                        ? "default"
                        : "outline"
                    }
                    aria-label={`${m.httpMethod} ${r.path}`}
                    onClick={() => setChosen({ resourceId: r.id, method: m.httpMethod })}
                  >
                    {m.httpMethod}
                  </Button>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
      {resource && method ? (
        <MethodPanel
          key={`${resource.id}-${method.httpMethod}`}
          instance={instance}
          apiId={apiId}
          resource={resource}
          method={method}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          No methods yet. Import an OpenAPI file, or deploy a stack.
        </p>
      )}
    </div>
  )
}

function MethodPanel({
  instance,
  apiId,
  resource,
  method,
}: {
  instance: string
  apiId: string
  resource: Resource
  method: Method
}) {
  const integration = method.integration
  const functionArn = integration?.uri ? functionArnOf(integration.uri) : undefined
  return (
    <section
      aria-label={`${method.httpMethod} ${resource.path}`}
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-mono font-medium">
          {method.httpMethod} {resource.path}
        </h2>
        <p className="text-sm text-muted-foreground">
          {integration ? integration.type : "No integration"}
          {method.authorization !== "NONE" && ` · authorization ${method.authorization}`}
          {method.apiKeyRequired && " · needs an API key (x-api-key)"}
        </p>
        {integration?.uri && !functionArn && (
          <p className="truncate font-mono text-xs text-muted-foreground">{integration.uri}</p>
        )}
      </div>
      {functionArn && <LambdaTarget instance={instance} apiId={apiId} functionArn={functionArn} />}
      <TestForm instance={instance} apiId={apiId} resource={resource} method={method} />
    </section>
  )
}

/** The method's Lambda function, and whether its resource policy lets this API invoke it. */
function LambdaTarget({
  instance,
  apiId,
  functionArn,
}: {
  instance: string
  apiId: string
  functionArn: string
}) {
  const allowed = useInvokeAllowed(instance, apiId, functionArn)
  const allow = useAllowInvoke(instance, apiId)
  const navigate = useNavigate()
  const name = functionNameOf(functionArn)
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>Lambda</span>
      <Button
        variant="link"
        className="h-auto px-0"
        onClick={() => navigate({ to: "/lambda/$fn", params: { fn: name } })}
      >
        {name}
      </Button>
      {allowed.data === true && <Badge variant="secondary">API Gateway may invoke it</Badge>}
      {allowed.data === false && (
        <>
          <Badge variant="destructive">
            Its policy doesn&apos;t let this API invoke it: calls answer 500
          </Badge>
          <Button
            size="sm"
            variant="outline"
            disabled={allow.isPending}
            onClick={() => allow.mutate(functionArn)}
          >
            Allow
          </Button>
        </>
      )}
      {(allowed.isError || allow.isError) && (
        <span className="text-destructive">{errorMessage(allowed.error ?? allow.error)}</span>
      )}
    </div>
  )
}

/**
 * A request to the method: path parameters, query string, headers, body.
 * Test calls it through TestInvokeMethod (no deployment needed, with
 * API Gateway's log); Copy as curl targets a stage's invoke URL.
 */
function TestForm({
  instance,
  apiId,
  resource,
  method,
}: {
  instance: string
  apiId: string
  resource: Resource
  method: Method
}) {
  const params = pathParameters(resource.path)
  const [values, setValues] = useState<Record<string, string>>({})
  const [query, setQuery] = useState("")
  const [headers, setHeaders] = useState(method.apiKeyRequired ? "x-api-key: " : "")
  const [body, setBody] = useState("")
  const test = useTestMethod(instance, apiId)
  const stages = useStages(instance, apiId)
  const endpoint = useInstanceChoice().current?.endpoint
  const path = fillPath(resource.path, values)
  const sendsBody = !["GET", "HEAD", "OPTIONS"].includes(method.httpMethod)
  const parsedHeaders = parseHeaders(headers)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (path === undefined) return
    test.mutate({
      resourceId: resource.id,
      httpMethod: method.httpMethod === "ANY" ? "GET" : method.httpMethod,
      pathWithQueryString: pathWithQuery(path, query),
      headers: parsedHeaders,
      body: sendsBody ? body : "",
    })
  }

  const stage = stages.data?.[0]?.name
  const curl =
    endpoint && stage && path !== undefined
      ? curlCommand(
          method.httpMethod === "ANY" ? "GET" : method.httpMethod,
          `${stageUrl(endpoint, apiId, stage)}${path}${queryString(query) ? `?${queryString(query)}` : ""}`,
          parsedHeaders,
          sendsBody ? body : "",
        )
      : undefined

  return (
    <form
      onSubmit={submit}
      aria-label="Test the method"
      className="flex flex-col gap-3 rounded-lg border p-3"
    >
      <div className="flex flex-wrap gap-3">
        {params.map((p) => (
          <Field key={p.name} className="w-48">
            <FieldLabel htmlFor={`param-${p.name}`}>{p.name}</FieldLabel>
            <Input
              id={`param-${p.name}`}
              autoComplete="off"
              spellCheck={false}
              placeholder={p.greedy ? "a/path" : "value"}
              value={values[p.name] ?? ""}
              onValueChange={(value) => setValues((v) => ({ ...v, [p.name]: value }))}
            />
          </Field>
        ))}
        <Field className="min-w-48 flex-1">
          <FieldLabel htmlFor="test-query">Query string</FieldLabel>
          <Input
            id="test-query"
            autoComplete="off"
            spellCheck={false}
            placeholder="x=1&y=2"
            value={query}
            onValueChange={(value) => setQuery(value)}
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="test-headers">Headers</FieldLabel>
        <Textarea
          id="test-headers"
          spellCheck={false}
          className="min-h-14 font-mono text-xs"
          placeholder="Name: value, one a line"
          value={headers}
          onChange={(e) => setHeaders(e.target.value)}
        />
      </Field>
      {sendsBody && (
        <Field>
          <FieldLabel htmlFor="test-body">Body</FieldLabel>
          <Textarea
            id="test-body"
            spellCheck={false}
            className="min-h-20 font-mono text-xs"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={path === undefined || test.isPending}>
          <PlayIcon data-icon="inline-start" />
          {test.isPending ? "Calling…" : "Test"}
        </Button>
        {curl && (
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            Copy as curl, to stage {stage}
            <CopyButton text={curl} what="the curl command" />
          </span>
        )}
        {path === undefined && <FieldDescription>Fill in every path parameter.</FieldDescription>}
      </div>
      {test.isError && <FieldError>{errorMessage(test.error)}</FieldError>}
      {test.data && (
        <section aria-label="Response" className="flex flex-col gap-2">
          <p className="text-sm">
            <Badge variant={test.data.status < 400 ? "secondary" : "destructive"}>
              {test.data.status}
            </Badge>{" "}
            <span className="text-muted-foreground">in {test.data.latencyMs} ms</span>
          </p>
          {Object.keys(test.data.headers).length > 0 && (
            <pre className="font-mono text-xs text-muted-foreground">
              {Object.entries(test.data.headers)
                .map(([k, v]) => `${k}: ${v}`)
                .join("\n")}
            </pre>
          )}
          <pre className="max-h-72 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">
            {test.data.body || "(no body)"}
          </pre>
          {test.data.log && (
            <details>
              <summary className="cursor-pointer text-sm">API Gateway&apos;s log</summary>
              <pre className="max-h-72 overflow-auto font-mono text-xs whitespace-pre-wrap">
                {test.data.log}
              </pre>
            </details>
          )}
        </section>
      )}
    </form>
  )
}
