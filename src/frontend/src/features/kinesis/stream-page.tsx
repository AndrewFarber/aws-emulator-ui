import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { Trash2Icon } from "lucide-react"
import { retentionLabel, type Stream } from "@/api/kinesis/map"
import { useDeleteStream, useStream } from "@/api/kinesis/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ConfigurationTab } from "./configuration-tab"
import { ConsumersTab } from "./consumers-tab"
import { DataViewer } from "./data-viewer"
import { PutRecordsDialog } from "./put-records-dialog"
import { ShardsTab } from "./shards-tab"
import { defaultStreamTab, isStreamTab, type StreamTab, streamTabs } from "./stream-tabs"

/** One stream: its mode and shards above tabs for its records, shards, consumers and settings. */
export function StreamPage() {
  const where = useWhere()
  const { stream } = useParams({ from: "/kinesis/streams/$stream" })
  const tab = useSearch({
    from: "/kinesis/streams/$stream",
    select: (s) => s.tab ?? defaultStreamTab,
  })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/kinesis/streams" })
  const show = (next: StreamTab) =>
    navigate({
      to: "/kinesis/streams/$stream",
      params: { stream },
      search: next === defaultStreamTab ? {} : { tab: next },
      replace: true,
    })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="stream-title">
      <PageBreadcrumb
        crumbs={[
          { label: "Kinesis" },
          { label: "Data streams", onOpen: openList },
          { label: stream },
        ]}
      />
      <StreamView where={where} name={stream} tab={tab} onTab={show} onDeleted={openList} />
    </section>
  )
}

function StreamView({
  where,
  name,
  tab,
  onTab,
  onDeleted,
}: {
  where: RegionParams
  name: string
  tab: StreamTab
  onTab: (tab: StreamTab) => void
  onDeleted: () => void
}) {
  const described = useStream(where, name)
  if (described.isPending) return <Skeleton className="h-32" />
  if (described.isError) {
    return <CallFailed error={described.error}>Couldn&apos;t open stream {name}</CallFailed>
  }
  const stream = described.data
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="stream-title" className="font-heading text-lg font-medium">
              {name}
            </h1>
            <Badge variant={stream.status === "ACTIVE" ? "secondary" : "outline"}>
              {stream.status}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {stream.onDemand ? "On demand" : "Provisioned"} · {stream.openShards ?? "…"} open shards
            · keeps records {retentionLabel(stream.retentionHours ?? 24)} ·{" "}
            {stream.encrypted ? "encrypted" : "not encrypted"}
          </p>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{stream.arn}</p>
            <CopyButton text={stream.arn} what="stream ARN" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <PutRecordsDialog where={where} stream={name} />
          <DeleteStreamButton where={where} stream={stream} onDeleted={onDeleted} />
        </div>
      </div>
      <Tabs value={tab} onValueChange={(next) => isStreamTab(next) && onTab(next)}>
        <TabsList aria-label="Stream tabs">
          {streamTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="data" className="pt-3">
          <DataViewer where={where} stream={name} />
        </TabsContent>
        <TabsContent value="shards" className="pt-3">
          <ShardsTab where={where} stream={stream} />
        </TabsContent>
        <TabsContent value="consumers" className="pt-3">
          <ConsumersTab where={where} arn={stream.arn} />
        </TabsContent>
        <TabsContent value="configuration" className="pt-3">
          <ConfigurationTab where={where} stream={stream} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function DeleteStreamButton({
  where,
  stream,
  onDeleted,
}: {
  where: RegionParams
  stream: Stream
  onDeleted: () => void
}) {
  const remove = useDeleteStream(where)
  return (
    <ConfirmButton
      trigger={<Button variant="destructive" />}
      title={`Delete stream ${stream.name}?`}
      description="Its records go with it, and so do its enhanced fan-out consumers."
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes stream ${stream.name} and its records`}
      done={`Deleted stream ${stream.name}`}
      failed={`Couldn't delete stream ${stream.name}`}
      onConfirm={async () => {
        await remove.mutateAsync(stream.name)
        onDeleted()
      }}
    >
      <Trash2Icon data-icon="inline-start" />
      Delete stream
    </ConfirmButton>
  )
}
