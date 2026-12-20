import { RefreshCwIcon } from "lucide-react"
import { useState } from "react"

import type { WafWebAcl } from "@/api/waf/client"
import { useWafSampledRequests } from "@/api/waf/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage, formatDate } from "@/lib/format"

/** A metric name samples can be read for: the web ACL's own (its default action) or a rule's. */
type SampleSource = { metricName: string; label: string }

/** The metric names of the web ACL and of each rule that keeps samples. */
function sampleSources(acl: WafWebAcl): SampleSource[] {
  const sources: SampleSource[] = [{ metricName: acl.metricName, label: "Default action" }]
  for (const rule of acl.rules) {
    const visibility = rule.raw.VisibilityConfig as
      | { MetricName?: string; SampledRequestsEnabled?: boolean }
      | undefined
    if (!visibility?.MetricName || !visibility.SampledRequestsEnabled) continue
    sources.push({ metricName: visibility.MetricName, label: `Rule ${rule.name}` })
  }
  return sources
}

/** The requests WAF sampled in the last three hours, for the web ACL or one of its rules. */
export function SampledRequests({ instance, acl }: { instance: string; acl: WafWebAcl }) {
  const sources = sampleSources(acl)
  const [chosen, setChosen] = useState(sources[0].metricName)
  // A rule deleted since it was picked falls back to the web ACL's own samples.
  const metricName = sources.some((s) => s.metricName === chosen) ? chosen : sources[0].metricName
  const samples = useWafSampledRequests(instance, acl, metricName)

  return (
    <section aria-labelledby="samples-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="samples-title" className="font-heading font-medium">
            Sampled requests
          </h2>
          <p className="text-sm text-muted-foreground">
            Requests WAF decided in the last 3 hours, for the default action or one rule.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            items={sources.map((s) => ({ value: s.metricName, label: s.label }))}
            value={metricName}
            onValueChange={(next) => setChosen((next as string | null) ?? metricName)}
          >
            <SelectTrigger aria-label="Samples for">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sources.map((s) => (
                <SelectItem key={s.metricName} value={s.metricName} label={s.label}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh sampled requests"
            disabled={samples.isFetching}
            onClick={() => samples.refetch()}
          >
            <RefreshCwIcon />
          </Button>
        </div>
      </div>
      <SampleTable samples={samples} />
    </section>
  )
}

function SampleTable({ samples }: { samples: ReturnType<typeof useWafSampledRequests> }) {
  if (samples.isPending) {
    return <Skeleton className="h-16" />
  }
  if (samples.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read sampled requests</AlertTitle>
        <AlertDescription>{errorMessage(samples.error)}</AlertDescription>
      </Alert>
    )
  }
  if (samples.data.length === 0) {
    return (
      <p className="rounded-lg border p-4 text-sm text-muted-foreground">
        No requests sampled in the last 3 hours.
      </p>
    )
  }
  return (
    <Table aria-label="Sampled requests">
      <TableHeader>
        <TableRow>
          <TableHead>Time</TableHead>
          <TableHead>Action</TableHead>
          <TableHead>Client IP</TableHead>
          <TableHead>Request</TableHead>
          <TableHead>Rule in group</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {samples.data.map((s, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: samples have no ID, and two can be alike
          <TableRow key={i}>
            <TableCell className="tabular-nums">{formatDate(s.time)}</TableCell>
            <TableCell>
              <Badge variant={s.action === "BLOCK" ? "destructive" : "outline"}>{s.action}</Badge>
            </TableCell>
            <TableCell className="font-mono text-xs">
              {s.clientIp}
              {s.country && <span className="ml-1 text-muted-foreground">({s.country})</span>}
            </TableCell>
            <TableCell className="font-mono text-xs break-all whitespace-normal">
              {s.method} {s.uri}
            </TableCell>
            <TableCell>{s.ruleInGroup || "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
