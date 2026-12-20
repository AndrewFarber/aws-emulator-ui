import { useNavigate, useSearch } from "@tanstack/react-router"
import { HistoryIcon, PauseIcon, PlayIcon, RadioIcon, SearchIcon, SquareIcon } from "lucide-react"
import { useState } from "react"

import type {
  CloudTrailEvent,
  CloudTrailLookup,
  CloudTrailLookupKey,
  CloudTrailTimeRange,
} from "@/api/cloudtrail/client"
import {
  type EventFilter,
  filterEvents,
  isoToLocalInput,
  localInputToIso,
  rangeProblem,
} from "@/api/cloudtrail/events"
import { useCloudTrailEvents, useFollowedEvents } from "@/api/cloudtrail/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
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
import { EventPanel } from "./event-panel"
import { formatEventTime } from "./labels"

const minute = 60_000

/** How far back the history looks; "custom" takes a start and an end. */
const ranges = [
  { value: "15m", label: "Last 15 minutes", ms: 15 * minute },
  { value: "1h", label: "Last hour", ms: 60 * minute },
  { value: "24h", label: "Last 24 hours", ms: 24 * 60 * minute },
  { value: "7d", label: "Last 7 days", ms: 7 * 24 * 60 * minute },
  { value: "custom", label: "Custom range", ms: 0 },
] as const

type Range = (typeof ranges)[number]["value"]

/**
 * The attributes events can be looked up by, with an example value for each.
 * Not ResourceName or ResourceType: 1.0.1296 fills no event's Resources, so
 * they find nothing (the probe in docs/consoles/cloudtrail.md); the catalog's
 * LookupEvents still takes them.
 */
const attributes: { key: CloudTrailLookupKey; label: string; example: string }[] = [
  { key: "EventName", label: "Event name", example: "CreateQueue" },
  { key: "EventSource", label: "Event source", example: "sqs.amazonaws.com" },
  { key: "Username", label: "Username", example: "emulator" },
  { key: "AccessKeyId", label: "Access key ID", example: "AKIA…" },
  { key: "EventId", label: "Event ID", example: "0f6e6a3c-…" },
  { key: "ReadOnly", label: "Read only", example: "true or false" },
]

const accessChoices = [
  { value: "all", label: "Reads and writes" },
  { value: "read", label: "Reads only" },
  { value: "write", label: "Writes only" },
] as const

/** CloudTrail's event history: the calls the instance recorded, and the one in ?event=. */
export function EventHistoryPage() {
  const instance = useHealthyInstance()
  const selected = useSearch({ from: "/cloudtrail/events", select: (s) => s.event })
  const navigate = useNavigate()
  // Opens one event beside the list, or closes the panel with undefined.
  const select = (event: string | undefined) =>
    navigate({ to: "/cloudtrail/events", search: event ? { event } : {} })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="event-history-title">
      <PageBreadcrumb crumbs={[{ label: "CloudTrail" }, { label: "Event history" }]} />
      <h1 id="event-history-title" className="font-heading text-lg font-medium">
        Event history
      </h1>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <EventHistory instance={instance} selected={selected} onSelect={select} />}
    </section>
  )
}

/** What the list and the panel share: the open event, and looking up a value from it. */
type Selection = {
  selected: string | undefined
  onSelect: (event: string | undefined) => void
}

function EventHistory({ instance, selected, onSelect }: { instance: string } & Selection) {
  // The attribute offered first. With no value typed, the lookup finds every call, reads
  // included: a local person often looks for a GetObject.
  const [key, setKey] = useState<CloudTrailLookupKey>("EventName")
  const [value, setValue] = useState("")
  const [range, setRange] = useState<Range>("1h")
  const [customStart, setCustomStart] = useState(() =>
    isoToLocalInput(new Date(Date.now() - 60 * minute).toISOString()),
  )
  const [customEnd, setCustomEnd] = useState(() => isoToLocalInput(new Date().toISOString()))
  // The lookup last submitted; typing doesn't look up until then.
  const [applied, setApplied] = useState<CloudTrailLookup>({
    range: { kind: "relative", ms: 60 * minute },
  })
  const [formProblem, setFormProblem] = useState<string | undefined>(undefined)
  const [filter, setFilter] = useState<EventFilter>({ errorsOnly: false, access: "all" })
  // While following: the moment Follow from now was pressed.
  const [since, setSince] = useState<string | undefined>(undefined)
  const [paused, setPaused] = useState(false)
  const example = attributes.find((a) => a.key === key)?.example

  /** The time range the form describes, or why it can't be looked up. */
  function formRange(): CloudTrailTimeRange | string {
    if (range !== "custom") {
      const ms = ranges.find((r) => r.value === range)?.ms ?? 60 * minute
      return { kind: "relative", ms }
    }
    const start = localInputToIso(customStart)
    const end = localInputToIso(customEnd)
    const problem = rangeProblem(start, end)
    if (problem || !start || !end) {
      return problem ?? "Pick a start and an end."
    }
    return { kind: "absolute", start, end }
  }

  function lookUp(nextKey: CloudTrailLookupKey, nextValue: string) {
    const nextRange = formRange()
    if (typeof nextRange === "string") {
      setFormProblem(nextRange)
      return
    }
    setFormProblem(undefined)
    const trimmed = nextValue.trim()
    // An empty value looks up every event; LookupEvents refuses an empty attribute.
    setApplied({
      range: nextRange,
      ...(trimmed ? { attribute: { key: nextKey, value: trimmed } } : {}),
    })
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    lookUp(key, value)
  }

  /** Looks up the events that share a value of the open event, from its panel. */
  function lookUpValue(nextKey: CloudTrailLookupKey, nextValue: string) {
    setKey(nextKey)
    setValue(nextValue)
    lookUp(nextKey, nextValue)
  }

  function follow() {
    setSince(new Date().toISOString())
    setPaused(false)
  }

  function stopFollowing() {
    setSince(undefined)
    setPaused(false)
  }

  const shared = { instance, filter, selected, onSelect, onLookUp: lookUpValue }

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
          <SelectTrigger aria-label="Time range" className="w-40" disabled={since !== undefined}>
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
        {range === "custom" && since === undefined && (
          <>
            <Input
              type="datetime-local"
              aria-label="From"
              className="w-52"
              value={customStart}
              onValueChange={(next) => setCustomStart(next)}
            />
            <Input
              type="datetime-local"
              aria-label="To"
              className="w-52"
              value={customEnd}
              onValueChange={(next) => setCustomEnd(next)}
            />
          </>
        )}
        <Button type="submit" variant="outline">
          <SearchIcon data-icon="inline-start" />
          Look up
        </Button>
      </form>
      {formProblem && <p className="text-sm text-destructive">{formProblem}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Label className="font-normal">
          <Checkbox
            checked={filter.errorsOnly}
            onCheckedChange={(on) => setFilter({ ...filter, errorsOnly: on === true })}
          />
          Errors only
        </Label>
        <Select
          value={filter.access}
          onValueChange={(next) =>
            setFilter({ ...filter, access: (next as EventFilter["access"] | null) ?? "all" })
          }
        >
          <SelectTrigger aria-label="Reads or writes" className="w-44" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {accessChoices.map((c) => (
              <SelectItem key={c.value} value={c.value} label={c.label}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex items-center gap-2">
          {since === undefined ? (
            <Button variant="outline" size="sm" onClick={follow}>
              <RadioIcon data-icon="inline-start" />
              Follow from now
            </Button>
          ) : (
            <>
              <Button variant="outline" size="sm" onClick={() => setPaused(!paused)}>
                {paused ? (
                  <PlayIcon data-icon="inline-start" />
                ) : (
                  <PauseIcon data-icon="inline-start" />
                )}
                {paused ? "Resume" : "Pause"}
              </Button>
              <Button variant="ghost" size="sm" onClick={stopFollowing}>
                <SquareIcon data-icon="inline-start" />
                Stop following
              </Button>
            </>
          )}
        </div>
      </div>
      {since === undefined ? (
        <LookedUpEvents {...shared} lookup={applied} />
      ) : (
        <FollowedEvents {...shared} attribute={applied.attribute} since={since} paused={paused} />
      )}
    </div>
  )
}

type ListProps = Selection & {
  instance: string
  filter: EventFilter
  onLookUp: (key: CloudTrailLookupKey, value: string) => void
}

/** The events a lookup found, a page at a time. */
function LookedUpEvents({ lookup, ...props }: ListProps & { lookup: CloudTrailLookup }) {
  const found = useCloudTrailEvents(props.instance, lookup)
  const events = found.data?.pages.flatMap((page) => page.events) ?? []
  const refreshes = lookup.range.kind === "relative"
  const note = refreshes
    ? "Newest first; refreshed every 5 seconds until you load more."
    : "Newest first, in the range you picked."

  return (
    <EventsWithPanel
      {...props}
      events={events}
      pending={found.isPending}
      error={found.isError ? found.error : undefined}
      note={note}
      emptyTitle={lookup.attribute ? "No events match" : "No events in this time range"}
      following={false}
      more={
        found.hasNextPage && (
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            disabled={found.isFetchingNextPage}
            onClick={() => void found.fetchNextPage()}
          >
            {found.isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        )
      }
    />
  )
}

/** Every event since Follow from now was pressed, as they arrive. */
function FollowedEvents({
  attribute,
  since,
  paused,
  ...props
}: ListProps & { attribute: CloudTrailLookup["attribute"]; since: string; paused: boolean }) {
  const followed = useFollowedEvents(props.instance, attribute, since, paused)
  const start = formatEventTime(since)
  const note = paused
    ? `Following since ${start}, paused.`
    : `Following since ${start}: new events appear at the top every few seconds.`

  return (
    <EventsWithPanel
      {...props}
      events={followed.data ?? []}
      pending={followed.isPending}
      error={followed.isError ? followed.error : undefined}
      note={note}
      emptyTitle="No events since you started following"
      following={true}
    />
  )
}

/** The events table, filtered, and the open event's panel beside it. */
function EventsWithPanel({
  instance,
  filter,
  selected,
  onSelect,
  onLookUp,
  events,
  pending,
  error,
  note,
  emptyTitle,
  following,
  more,
}: ListProps & {
  events: CloudTrailEvent[]
  pending: boolean
  error: Error | undefined
  note: string
  emptyTitle: string
  following: boolean
  more?: React.ReactNode
}) {
  const shown = filterEvents(events, filter)
  const hidden = events.length - shown.length

  let body: React.ReactNode
  if (pending) {
    body = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  } else if (error) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't look up events</AlertTitle>
        <AlertDescription>{errorMessage(error)}</AlertDescription>
      </Alert>
    )
  } else if (shown.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HistoryIcon />
          </EmptyMedia>
          <EmptyTitle>{hidden > 0 ? "No loaded events pass the filters" : emptyTitle}</EmptyTitle>
          <EmptyDescription>
            {hidden > 0
              ? `${hidden} loaded events are hidden by Errors only or Reads or writes.`
              : "Call an operation on this instance, such as creating a queue or a bucket, and its event shows up here within seconds."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = (
      <Table aria-label="Events">
        <TableHeader>
          <TableRow>
            <TableHead>Time</TableHead>
            <TableHead>Event name</TableHead>
            <TableHead>Event source</TableHead>
            <TableHead>Username</TableHead>
            <TableHead>Error</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((event) => (
            <EventRow
              key={event.id}
              event={event}
              isSelected={event.id === selected}
              animate={following}
              onOpen={() => onSelect(event.id)}
            />
          ))}
        </TableBody>
      </Table>
    )
  }

  const list = (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        {note}
        {hidden > 0 && shown.length > 0 && ` Showing ${shown.length} of ${events.length} loaded.`}
      </p>
      {body}
      {more}
    </div>
  )

  if (!selected) {
    return list
  }
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      {list}
      <EventPanel
        instance={instance}
        id={selected}
        loaded={events.find((e) => e.id === selected)}
        onClose={() => onSelect(undefined)}
        onLookUp={onLookUp}
      />
    </div>
  )
}

/**
 * One event: failed calls stand out in red. While following, a row fades in
 * as it arrives, so new events stand out without a timer.
 */
function EventRow({
  event,
  isSelected,
  animate,
  onOpen,
}: {
  event: CloudTrailEvent
  isSelected: boolean
  animate: boolean
  onOpen: () => void
}) {
  const time = formatEventTime(event.time)
  const classes = [
    event.errorCode ? "bg-destructive/5" : "",
    animate ? "animate-in fade-in slide-in-from-top-1 duration-700" : "",
  ]
  return (
    <TableRow
      data-state={isSelected ? "selected" : undefined}
      className={classes.join(" ").trim() || undefined}
    >
      <TableCell className="whitespace-nowrap text-muted-foreground">{time}</TableCell>
      <TableCell className="max-w-56">
        <Button
          variant="link"
          className={`h-auto max-w-full px-0 ${event.errorCode ? "text-destructive" : ""}`}
          aria-label={`Open event ${event.name} at ${time}`}
          aria-current={isSelected || undefined}
          onClick={onOpen}
        >
          <span className="truncate">{event.name}</span>
        </Button>
      </TableCell>
      <TableCell className="font-mono text-xs">{event.source}</TableCell>
      <TableCell>{event.username ?? "—"}</TableCell>
      <TableCell>
        {event.errorCode ? (
          <Badge variant="destructive" className="max-w-40 truncate">
            {event.errorCode}
          </Badge>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
    </TableRow>
  )
}
