import { useNavigate, useParams } from "@tanstack/react-router"
import { useState } from "react"

import type { LogGroup } from "@/api/cloudwatchlogs/client"
import { useLogGroup, useSetRetention } from "@/api/cloudwatchlogs/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage, formatFileSize } from "@/lib/format"
import { formatMillis, retentionLabel } from "./format"
import { GroupSettings } from "./group-settings"
import { Insights } from "./insights"
import { LiveTail } from "./live-tail"
import { LogSearch } from "./log-search"
import { LogStreams } from "./log-streams"
import { RetentionSelect } from "./retention-select"
import { WriteLogEventDialog } from "./write-log-event-dialog"

/**
 * One log group: its details and retention, then tabs to follow it live, read
 * its streams, search it, query it with Insights, and change its settings.
 */
export function LogGroupPage() {
  const instance = useHealthyInstance()
  const { group } = useParams({ from: "/cloudwatchlogs/$group" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="log-group-title">
      <PageBreadcrumb
        crumbs={[
          { label: "CloudWatch Logs", onOpen: () => navigate({ to: "/cloudwatchlogs" }) },
          { label: group },
        ]}
      />
      {instance ? (
        <LogGroupView instance={instance} group={group} />
      ) : (
        <h1 id="log-group-title" className="font-heading text-lg font-medium break-all">
          {group}
        </h1>
      )}
    </section>
  )
}

function LogGroupView({ instance, group }: { instance: string; group: string }) {
  const details = useLogGroup(instance, group)
  // The stream whose events are shown; kept here so writing an event can show its stream.
  const [stream, setStream] = useState<string | undefined>(undefined)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open log group {group}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="log-group-title" className="font-heading text-lg font-medium break-all">
          {group}
        </h1>
        <WriteLogEventDialog
          instance={instance}
          group={group}
          stream={stream}
          onWritten={setStream}
        />
      </div>
      <Details instance={instance} group={details.data} />
      <Tabs defaultValue="live">
        <TabsList aria-label="Log group tabs">
          <TabsTrigger value="live">Live</TabsTrigger>
          <TabsTrigger value="streams">Log streams</TabsTrigger>
          <TabsTrigger value="search">Search</TabsTrigger>
          <TabsTrigger value="insights">Insights</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="live" className="pt-3">
          <LiveTail instance={instance} group={group} />
        </TabsContent>
        <TabsContent value="streams" className="pt-3">
          <LogStreams instance={instance} group={group} selected={stream} onSelect={setStream} />
        </TabsContent>
        <TabsContent value="search" className="pt-3">
          <LogSearch instance={instance} group={group} />
        </TabsContent>
        <TabsContent value="insights" className="pt-3">
          <Insights instance={instance} group={group} />
        </TabsContent>
        <TabsContent value="settings" className="pt-3">
          <GroupSettings instance={instance} group={details.data} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Details({ instance, group }: { instance: string; group: LogGroup }) {
  const rows = [
    { label: "ARN", value: group.arn },
    { label: "Deletion protection", value: group.deletionProtection ? "On" : "Off" },
    { label: "Created", value: formatMillis(group.created) },
    { label: "Stored", value: formatFileSize(group.storedBytes) },
  ]
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 text-sm">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="font-mono text-xs leading-5 break-all">{row.value}</dd>
        </div>
      ))}
      <dt className="text-muted-foreground">Retention</dt>
      <dd>
        {/* A new key when the retention changes, so the select starts from it. */}
        <RetentionControl
          key={group.retentionDays ?? "never"}
          instance={instance}
          group={group.name}
          current={group.retentionDays}
        />
      </dd>
    </dl>
  )
}

/** Picks a new retention, then applies it after asking: a shorter one deletes older events. */
function RetentionControl({
  instance,
  group,
  current,
}: {
  instance: string
  group: string
  current: number | undefined
}) {
  const [draft, setDraft] = useState(current)
  const setRetention = useSetRetention(instance, group)
  const label = retentionLabel(draft)

  return (
    <div className="flex flex-wrap items-center gap-2">
      <RetentionSelect value={draft} onChange={setDraft} className="w-40" />
      {draft !== current && (
        <ConfirmButton
          trigger={<Button variant="outline" size="sm" />}
          title={`Set retention to ${label}?`}
          description={
            draft
              ? `Events older than ${label} are deleted.`
              : "Events are kept until the group or its streams are deleted."
          }
          confirmLabel="Apply"
          agentConfirm={`Sets the retention of log group ${group} to ${label}, deleting older events`}
          done={`Set retention of ${group} to ${label}`}
          failed={`Couldn't set retention of ${group}`}
          onConfirm={() => setRetention.mutateAsync(draft)}
        >
          Apply
        </ConfirmButton>
      )}
    </div>
  )
}
