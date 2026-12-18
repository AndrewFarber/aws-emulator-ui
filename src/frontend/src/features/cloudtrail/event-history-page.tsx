import { ChevronDownIcon, ChevronRightIcon, HistoryIcon, SearchIcon } from "lucide-react"
import { Fragment, useState } from "react"

import type {
  CloudTrailEvent,
  CloudTrailLookup,
  CloudTrailLookupKey,
} from "@/api/cloudtrail/client"
import { useCloudTrailEvents } from "@/api/cloudtrail/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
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
import { errorMessage } from "@/lib/format"

const minute = 60_000

/** How far back the history looks. */
const ranges = [
  { value: "15m", label: "Last 15 minutes", ms: 15 * minute },
  { value: "1h", label: "Last hour", ms: 60 * minute },
  { value: "24h", label: "Last 24 hours", ms: 24 * 60 * minute },
  { value: "7d", label: "Last 7 days", ms: 7 * 24 * 60 * minute },
] as const

type Range = (typeof ranges)[number]["value"]

/** The attributes events can be filtered on, with an example value for each. */
const attributes: { key: CloudTrailLookupKey; label: string; example: string }[] = [
  { key: "EventName", label: "Event name", example: "CreateQueue" },
  { key: "EventSource", label: "Event source", example: "sqs.amazonaws.com" },
  { key: "Username", label: "Username", example: "emulator" },
  { key: "ResourceName", label: "Resource name", example: "my-queue" },
  { key: "ResourceType", label: "Resource type", example: "AWS::SQS::Queue" },
  { key: "ReadOnly", label: "Read only", example: "true or false" },
  { key: "AccessKeyId", label: "Access key ID", example: "AKIA…" },
]

/** Every column of the events table, for a row that spans them all. */
const eventColumns = 6

const eventTime = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium" })

/** An event's time, in local time to the second. */
function formatEventTime(iso: string): string {
  const time = new Date(iso)
  return Number.isNaN(time.getTime()) ? "—" : eventTime.format(time)
}

/** CloudTrail's event history: the API calls the instance recorded, newest first. */
export function EventHistoryPage() {
  const instance = useHealthyInstance()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="event-history-title">
      <PageBreadcrumb crumbs={[{ label: "CloudTrail" }]} />
      <h1 id="event-history-title" className="font-heading text-lg font-medium">
        Event history
      </h1>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <EventTable instance={instance} />}
    </section>
  )
}

function EventTable({ instance }: { instance: string }) {
  const [key, setKey] = useState<CloudTrailLookupKey>("ReadOnly")
  // Like the AWS console, start with write calls only: reads include this page's own lookups.
  const [value, setValue] = useState("false")
  const [range, setRange] = useState<Range>("1h")
  // The filter last submitted; typing doesn't look up until then.
  const [applied, setApplied] = useState<CloudTrailLookup["attribute"]>({
    key: "ReadOnly",
    value: "false",
  })
  const [opened, setOpened] = useState<string | undefined>(undefined)
  const rangeMs = ranges.find((r) => r.value === range)?.ms ?? 60 * minute
  const found = useCloudTrailEvents(instance, { attribute: applied, rangeMs })
  const example = attributes.find((a) => a.key === key)?.example

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = value.trim()
    // An empty value looks up every event; LookupEvents refuses an empty attribute.
    setApplied(trimmed ? { key, value: trimmed } : undefined)
  }

  const events = found.data?.pages.flatMap((page) => page.events) ?? []

  let body: React.ReactNode
  if (found.isPending) {
    body = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  } else if (found.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't look up events</AlertTitle>
        <AlertDescription>{errorMessage(found.error)}</AlertDescription>
      </Alert>
    )
  } else if (events.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HistoryIcon />
          </EmptyMedia>
          <EmptyTitle>{applied ? "No events match" : "No events in this time range"}</EmptyTitle>
          <EmptyDescription>
            Call an operation on this instance, such as creating a queue or a bucket, and its event
            shows up here within seconds.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = (
      <Table aria-label="Events">
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <span className="sr-only">Details</span>
            </TableHead>
            <TableHead>Time</TableHead>
            <TableHead>Event name</TableHead>
            <TableHead>Event source</TableHead>
            <TableHead>Username</TableHead>
            <TableHead>Resources</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((event) => (
            <EventRow
              key={event.id}
              event={event}
              isOpen={opened === event.id}
              onToggle={() => setOpened(opened === event.id ? undefined : event.id)}
            />
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Select
          value={key}
          onValueChange={(next) => setKey((next as CloudTrailLookupKey | null) ?? "EventName")}
        >
          <SelectTrigger aria-label="Lookup attribute" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {attributes.map((a) => (
              <SelectItem key={a.key} value={a.key} label={a.label}>
                {a.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          aria-label="Attribute value"
          placeholder={`e.g. ${example}; empty for every event`}
          autoComplete="off"
          spellCheck={false}
          className="min-w-64 flex-1 font-mono"
          value={value}
          onValueChange={(next) => setValue(next)}
        />
        <Select value={range} onValueChange={(next) => setRange((next as Range | null) ?? "1h")}>
          <SelectTrigger aria-label="Time range" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ranges.map((r) => (
              <SelectItem key={r.value} value={r.value} label={r.label}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" variant="outline">
          <SearchIcon data-icon="inline-start" />
          Look up
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">
        Newest first; refreshed every 5 seconds. This release records calls to S3, SQS, IAM, STS,
        KMS, SSM, CloudWatch Logs, Cognito, ECR and CloudTrail only, and leaves each event's
        resources empty, so a resource lookup finds nothing.
      </p>
      {body}
      {found.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={found.isFetchingNextPage}
          onClick={() => void found.fetchNextPage()}
        >
          {found.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  )
}

/** One event, and when open, the whole event as CloudTrail records it. */
function EventRow({
  event,
  isOpen,
  onToggle,
}: {
  event: CloudTrailEvent
  isOpen: boolean
  onToggle: () => void
}) {
  const time = formatEventTime(event.time)
  return (
    <Fragment>
      <TableRow>
        <TableCell>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-expanded={isOpen}
            aria-label={`${isOpen ? "Hide" : "Show"} event ${event.name} at ${time}`}
            onClick={onToggle}
          >
            {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
          </Button>
        </TableCell>
        <TableCell className="whitespace-nowrap text-muted-foreground">{time}</TableCell>
        <TableCell className="font-medium">{event.name}</TableCell>
        <TableCell className="font-mono text-xs">{event.source}</TableCell>
        <TableCell>{event.username ?? "—"}</TableCell>
        <TableCell className="max-w-72 font-mono text-xs break-all">
          {event.resources.length > 0 ? event.resources.join(", ") : "—"}
        </TableCell>
      </TableRow>
      {isOpen && (
        <TableRow>
          <TableCell colSpan={eventColumns} className="bg-muted/30">
            <pre className="max-h-96 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
              {event.json}
            </pre>
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  )
}
