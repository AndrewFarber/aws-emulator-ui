import { useNavigate } from "@tanstack/react-router"
import { FilterIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { annotationClause } from "./filters"
import { type DetailField, segmentDetails } from "./segment-details"
import type { Span } from "./segments"

/**
 * The selected segment or subsegment, by kind: its overview, annotations,
 * metadata, the AWS call it made, its SQL, its exceptions with their stack,
 * and its JSON. A tab with nothing to show is left out.
 */
export function SegmentPanel({ span }: { span: Span }) {
  const navigate = useNavigate()
  const details = segmentDetails(span.raw)
  const json = typeof span.raw === "string" ? span.raw : JSON.stringify(span.raw, null, 2)
  // Why a request failed comes first, when it did.
  const first = details.exceptions.length > 0 ? "exceptions" : "overview"

  /** Opens Traces filtered by one of this segment's annotations. */
  function filterBy(key: string, value: string | number | boolean) {
    navigate({ to: "/xray", search: { filter: annotationClause(key, value) } })
  }

  return (
    <aside
      aria-label="Segment details"
      className="flex min-w-0 flex-col gap-2 rounded-lg border p-3"
    >
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium">
        {span.subsegment ? "Subsegment" : "Segment"} {span.name}
        {span.inferred && <Badge variant="outline">Inferred</Badge>}
      </h3>
      {/* Keyed by the span, so choosing another opens its first tab. */}
      <Tabs key={span.key} defaultValue={first}>
        <TabsList aria-label="Segment views" className="flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          {details.annotations.length > 0 && (
            <TabsTrigger value="annotations">Annotations</TabsTrigger>
          )}
          {details.metadata && <TabsTrigger value="metadata">Metadata</TabsTrigger>}
          {details.aws.length > 0 && <TabsTrigger value="aws">AWS call</TabsTrigger>}
          {details.sql.length > 0 && <TabsTrigger value="sql">SQL</TabsTrigger>}
          {details.exceptions.length > 0 && (
            <TabsTrigger value="exceptions">Exceptions</TabsTrigger>
          )}
          <TabsTrigger value="json">JSON</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="pt-2">
          <Fields fields={details.overview} />
        </TabsContent>
        <TabsContent value="annotations" className="pt-2">
          <ul aria-label="Annotations" className="flex flex-col gap-1 text-sm">
            {details.annotations.map((a) => (
              <li key={a.key} className="flex items-center gap-2">
                <span className="text-muted-foreground">{a.key}</span>
                <span className="font-mono text-xs">{JSON.stringify(a.value)}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Filter traces by annotation ${a.key}`}
                  title="Open Traces filtered by this annotation"
                  onClick={() => filterBy(a.key, a.value)}
                >
                  <FilterIcon />
                </Button>
              </li>
            ))}
          </ul>
        </TabsContent>
        <TabsContent value="metadata" className="pt-2">
          <Json text={details.metadata ?? ""} />
        </TabsContent>
        <TabsContent value="aws" className="pt-2">
          <Fields fields={details.aws} />
          {details.queue && (
            <Button
              variant="link"
              size="sm"
              className="px-0"
              onClick={() =>
                navigate({ to: "/sqs/$queue", params: { queue: details.queue ?? "" } })
              }
            >
              Open queue {details.queue} in SQS
            </Button>
          )}
        </TabsContent>
        <TabsContent value="sql" className="pt-2">
          <Fields fields={details.sql} />
        </TabsContent>
        <TabsContent value="exceptions" className="pt-2">
          <ul aria-label="Exceptions" className="flex flex-col gap-3">
            {details.exceptions.map((e, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: exceptions can repeat
              <li key={i} className="flex flex-col gap-1">
                <p className="text-sm font-medium text-destructive">
                  {e.message}
                  {e.type && (
                    <span className="font-normal text-muted-foreground"> ({e.type})</span>
                  )}
                  {e.remote && (
                    <span className="font-normal text-muted-foreground"> · remote</span>
                  )}
                </p>
                {e.stack.length > 0 && (
                  <pre className="overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
                    {e.stack.join("\n")}
                  </pre>
                )}
              </li>
            ))}
          </ul>
        </TabsContent>
        <TabsContent value="json" className="pt-2">
          <Json text={json} />
        </TabsContent>
      </Tabs>
    </aside>
  )
}

/** Labelled values, one per row. */
function Fields({ fields }: { fields: DetailField[] }) {
  return (
    <dl className="grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-1 text-sm">
      {fields.map((f) => (
        <div key={f.label} className="contents">
          <dt className="text-muted-foreground">{f.label}</dt>
          <dd className="min-w-0 font-mono text-xs break-all">{f.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Json({ text }: { text: string }) {
  return (
    <pre className="max-h-96 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">
      {text}
    </pre>
  )
}
