import { useNavigate } from "@tanstack/react-router"
import { ExternalLinkIcon, SearchIcon, XIcon } from "lucide-react"

import type { CloudTrailEvent, CloudTrailLookupKey } from "@/api/cloudtrail/client"
import { eventLinks, lookupValues, prettyJson } from "@/api/cloudtrail/events"
import { useCloudTrailEvent } from "@/api/cloudtrail/queries"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { resourcePages } from "@/features/cloudformation/resource-pages"
import { errorMessage } from "@/lib/format"
import { formatEventTime, yesNo } from "./labels"

/**
 * One event beside the history: who called and from where, what it sent and
 * got back, what it names, and its whole record. An event among those loaded
 * shows at once; one opened from the URL alone is looked up by its ID.
 */
export function EventPanel({
  instance,
  id,
  loaded,
  onClose,
  onLookUp,
}: {
  instance: string
  id: string
  loaded: CloudTrailEvent | undefined
  onClose: () => void
  onLookUp: (key: CloudTrailLookupKey, value: string) => void
}) {
  const found = useCloudTrailEvent(instance, id, loaded === undefined)
  const event = loaded ?? found.data

  let body: React.ReactNode
  if (event) {
    body = <EventTabs event={event} onLookUp={onLookUp} />
  } else if (found.isPending) {
    body = <Skeleton className="h-32" />
  } else if (found.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't look up event {id}</AlertTitle>
        <AlertDescription>{errorMessage(found.error)}</AlertDescription>
      </Alert>
    )
  } else {
    body = (
      <p className="text-sm text-muted-foreground">
        No event with this ID in the last 90 days of the event history.
      </p>
    )
  }

  return (
    <aside
      aria-labelledby="event-title"
      className="flex min-w-0 flex-col gap-4 rounded-lg border p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h2 id="event-title" className="font-heading font-medium break-all">
            {event?.name ?? id}
          </h2>
          {event && (
            <span className="text-xs text-muted-foreground">
              {formatEventTime(event.time)} · {event.source}
            </span>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      {body}
    </aside>
  )
}

function EventTabs({
  event,
  onLookUp,
}: {
  event: CloudTrailEvent
  onLookUp: (key: CloudTrailLookupKey, value: string) => void
}) {
  return (
    <Tabs defaultValue="summary">
      <TabsList aria-label="Event details">
        <TabsTrigger value="summary">Summary</TabsTrigger>
        <TabsTrigger value="request">Request</TabsTrigger>
        <TabsTrigger value="response">Response</TabsTrigger>
        <TabsTrigger value="resources">Referenced</TabsTrigger>
        <TabsTrigger value="record">Record</TabsTrigger>
      </TabsList>
      <TabsContent value="summary" className="flex flex-col gap-3 pt-3">
        <Summary event={event} onLookUp={onLookUp} />
      </TabsContent>
      <TabsContent value="request" className="pt-3">
        <JsonBlock
          value={event.requestParameters}
          what="request parameters"
          none="The record holds no request parameters."
        />
      </TabsContent>
      <TabsContent value="response" className="pt-3">
        <JsonBlock
          value={event.responseElements}
          what="response elements"
          none={
            event.errorCode
              ? "The call failed, so nothing came back."
              : "The record holds no response elements."
          }
        />
      </TabsContent>
      <TabsContent value="resources" className="pt-3">
        <Resources event={event} />
      </TabsContent>
      <TabsContent value="record" className="flex flex-col gap-2 pt-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">The event as CloudTrail records it.</p>
          <CopyButton text={event.json} what="event record" />
        </div>
        <pre className="max-h-[32rem] overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
          {event.json}
        </pre>
      </TabsContent>
    </Tabs>
  )
}

/** Who called, from where, and how it ended; a value's button looks up its other events. */
function Summary({
  event,
  onLookUp,
}: {
  event: CloudTrailEvent
  onLookUp: (key: CloudTrailLookupKey, value: string) => void
}) {
  const identity = event.identity
  const rows = [
    { label: "Identity type", value: identity?.type },
    { label: "ARN", value: identity?.arn },
    { label: "Account", value: identity?.accountId },
    { label: "Source IP", value: event.sourceIp },
    { label: "User agent", value: event.userAgent },
    { label: "Region", value: event.region },
    { label: "Read only", value: yesNo(event.readOnly) },
    { label: "Event ID", value: event.id },
  ]

  return (
    <>
      {event.errorCode && (
        <Alert variant="destructive">
          <AlertTitle>Failed: {event.errorCode}</AlertTitle>
          {event.errorMessage && <AlertDescription>{event.errorMessage}</AlertDescription>}
        </Alert>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {lookupValues(event).map((v) => (
          <div key={v.key} className="contents">
            <dt className="text-muted-foreground">{v.label}</dt>
            <dd className="flex min-w-0 items-center gap-1">
              <span className="font-mono text-xs break-all">{v.value}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Look up events with ${v.label} ${v.value}`}
                title="Look up the events with this value"
                onClick={() => onLookUp(v.key, v.value)}
              >
                <SearchIcon />
              </Button>
            </dd>
          </div>
        ))}
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 font-mono text-xs leading-5 break-all">{row.value || "—"}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

/** A part of the record as JSON, with a copy button, or a line saying there's none. */
function JsonBlock({ value, what, none }: { value: unknown; what: string; none: string }) {
  const text = prettyJson(value)
  if (!text) {
    return <p className="text-sm text-muted-foreground">{none}</p>
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        <CopyButton text={text} what={what} />
      </div>
      <pre className="max-h-96 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
        {text}
      </pre>
    </div>
  )
}

/**
 * What the event referenced: CloudTrail's own Resources list (AWS's console:
 * "Resources referenced"), and a link to each that has a page in the app,
 * found from that list or, when it's empty, from the request parameters.
 */
function Resources({ event }: { event: CloudTrailEvent }) {
  const navigate = useNavigate()
  const links = eventLinks(event).filter((link) => resourcePages[link.type])

  return (
    <div className="flex flex-col gap-3">
      {event.resources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          The event&apos;s Resources list is empty: this instance fills it for no event. Links
          below, if any, come from its request parameters.
        </p>
      ) : (
        <ul className="flex flex-col gap-1 font-mono text-xs">
          {event.resources.map((r) => (
            <li key={`${r.type ?? ""} ${r.name}`} className="break-all">
              {r.type && <span className="text-muted-foreground">{r.type} </span>}
              {r.name}
            </li>
          ))}
        </ul>
      )}
      {links.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">Open in Slipwork</h3>
          {links.map((link) => (
            <Button
              key={`${link.type} ${link.id}`}
              variant="link"
              className="h-auto justify-start px-0"
              onClick={() => resourcePages[link.type]?.(navigate, link.id)}
            >
              <ExternalLinkIcon data-icon="inline-start" />
              <span className="truncate">
                {link.type} {link.id}
              </span>
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
