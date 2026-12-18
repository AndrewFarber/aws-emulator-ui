import { useNavigate, useParams } from "@tanstack/react-router"
import { useState } from "react"

import type { TraceService } from "@/api/xray/client"
import { useTrace, useTraceGraph } from "@/api/xray/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"
import { formatSeconds } from "./format"
import { traceSpans } from "./segments"
import { Timeline } from "./timeline"

/** One trace: its segments as a timeline, one segment's JSON, and its service map. */
export function TracePage() {
  const instance = useHealthyInstance()
  const { trace } = useParams({ from: "/xray/$trace" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="trace-title">
      <PageBreadcrumb
        crumbs={[{ label: "X-Ray", onOpen: () => navigate({ to: "/xray" }) }, { label: trace }]}
      />
      <h1 id="trace-title" className="font-heading font-mono text-lg font-medium break-all">
        {trace}
      </h1>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <Segments instance={instance} trace={trace} />}
      {instance && <ServiceMap instance={instance} trace={trace} />}
    </section>
  )
}

function Segments({ instance, trace }: { instance: string; trace: string }) {
  const found = useTrace(instance, trace)
  // The selected row's key; undefined selects the first row.
  const [selected, setSelected] = useState<string | undefined>(undefined)

  if (found.isPending) {
    return <Skeleton className="h-40" />
  }
  if (found.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open trace {trace}</AlertTitle>
        <AlertDescription>{errorMessage(found.error)}</AlertDescription>
      </Alert>
    )
  }
  const spans = traceSpans(found.data.segments)
  const shown = spans.find((s) => s.key === selected) ?? spans[0]
  const raw = typeof shown?.raw === "string" ? shown.raw : JSON.stringify(shown?.raw, null, 2)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-base font-medium">Timeline</h2>
        <p className="text-xs text-muted-foreground">
          {spans.length} segments and subsegments over {formatSeconds(found.data.duration)}. Red is
          a fault, amber an error, violet a throttle. Select one to see its JSON.
        </p>
      </div>
      <Timeline spans={spans} selected={shown?.key} onSelect={setSelected} />
      {shown && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">
            {shown.subsegment ? "Subsegment" : "Segment"} {shown.name}
          </h3>
          <pre className="max-h-96 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">
            {raw}
          </pre>
        </div>
      )}
    </div>
  )
}

/** The services the trace passed through, from GetTraceGraph, with the calls between them. */
function ServiceMap({ instance, trace }: { instance: string; trace: string }) {
  const graph = useTraceGraph(instance, trace)

  let body: React.ReactNode
  if (graph.isPending) {
    body = <Skeleton className="h-24" />
  } else if (graph.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the service map</AlertTitle>
        <AlertDescription>{errorMessage(graph.error)}</AlertDescription>
      </Alert>
    )
  } else if (graph.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">X-Ray has no service map for it.</p>
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Service</TableHead>
            <TableHead>Type</TableHead>
            <TableHead className="text-right">Requests</TableHead>
            <TableHead className="text-right">Errors</TableHead>
            <TableHead className="text-right">Faults</TableHead>
            <TableHead>Calls</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {graph.data.map((service) => (
            <TableRow key={service.referenceId}>
              <TableCell>
                <span className="flex items-center gap-2">
                  {service.name}
                  {service.root && <Badge variant="secondary">Entry</Badge>}
                </span>
              </TableCell>
              <TableCell className="text-muted-foreground">{service.type ?? "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{service.requests}</TableCell>
              <TableCell className="text-right tabular-nums">{service.errors}</TableCell>
              <TableCell className="text-right tabular-nums">{service.faults}</TableCell>
              <TableCell>
                <Calls service={service} services={graph.data} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-heading text-base font-medium">Service map</h2>
      {body}
    </div>
  )
}

/** A service's calls to others: "→ db (1 call, 200 ms average)" per edge. */
function Calls({ service, services }: { service: TraceService; services: TraceService[] }) {
  if (service.edges.length === 0) {
    return <span className="text-muted-foreground">—</span>
  }
  return (
    <ul className="flex flex-col gap-0.5 text-xs">
      {service.edges.map((edge) => {
        const called = services.find((s) => s.referenceId === edge.to)
        const name = called ? `${called.name}${called.type ? ` (${called.type})` : ""}` : "?"
        const plural = edge.calls === 1 ? "call" : "calls"
        const average =
          edge.averageSeconds === undefined ? "" : `, ${formatSeconds(edge.averageSeconds)} average`
        return (
          <li key={edge.to}>
            → {name}: {edge.calls} {plural}
            {average}
          </li>
        )
      })}
    </ul>
  )
}
