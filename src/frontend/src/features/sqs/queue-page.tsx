import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { EraserIcon, Trash2Icon } from "lucide-react"

import type { QueueState } from "@/api/sqs/client"
import { useDeleteQueue, usePurgeQueue, useQueue } from "@/api/sqs/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage } from "@/lib/format"
import { ConsumersTab } from "./consumers-tab"
import { DeadLetterTab } from "./dead-letter-tab"
import { EditSettingsDialog } from "./edit-settings-dialog"
import { durationLabel } from "./labels"
import { MessagesTab } from "./messages-tab"
import { defaultQueueTab, isQueueTab, type QueueTab, queueTabs } from "./queue-tabs"
import { SendMessageDialog } from "./send-message-dialog"
import { SettingsTab } from "./settings-tab"
import { TagsTab } from "./tags-tab"

/**
 * One queue: its counts above tabs for its messages (send, show, receive),
 * settings, dead-letter queue, consumers and producers, and tags.
 */
export function QueuePage() {
  const instance = useHealthyInstance()
  const { queue } = useParams({ from: "/sqs/$queue" })
  const tab = useSearch({ from: "/sqs/$queue", select: (s) => s.tab ?? defaultQueueTab })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/sqs" })
  const openQueue = (name: string) => navigate({ to: "/sqs/$queue", params: { queue: name } })
  // The tab goes in the URL, so a reload or a link keeps it; Messages, the default, stays out.
  const showTab = (next: QueueTab) =>
    navigate({
      to: "/sqs/$queue",
      params: { queue },
      search: next === defaultQueueTab ? {} : { tab: next },
      replace: true,
    })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="queue-title">
      <PageBreadcrumb crumbs={[{ label: "SQS", onOpen: openList }, { label: queue }]} />
      {instance ? (
        <QueueView
          instance={instance}
          queue={queue}
          tab={tab}
          onTab={showTab}
          onOpenQueue={openQueue}
          onDeleted={openList}
        />
      ) : (
        <h1 id="queue-title" className="font-heading text-lg font-medium">
          {queue}
        </h1>
      )}
    </section>
  )
}

function QueueView({
  instance,
  queue,
  tab,
  onTab,
  onOpenQueue,
  onDeleted,
}: {
  instance: string
  queue: string
  tab: QueueTab
  onTab: (tab: QueueTab) => void
  onOpenQueue: (name: string) => void
  onDeleted: () => void
}) {
  const details = useQueue(instance, queue)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open queue {queue}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const state = details.data
  const { url, settings } = state
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="queue-title" className="font-heading text-lg font-medium">
              {queue}
            </h1>
            {state.fifo && <Badge variant="secondary">FIFO</Badge>}
          </div>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{url}</p>
            <CopyButton text={url} what="queue URL" />
          </div>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{state.arn}</p>
            <CopyButton text={state.arn} what="queue ARN" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <SendMessageDialog
            instance={instance}
            queue={queue}
            url={url}
            fifo={state.fifo}
            contentBasedDeduplication={settings.contentBasedDeduplication}
          />
          <PurgeButton instance={instance} queue={queue} url={url} />
          <EditSettingsDialog instance={instance} queue={queue} url={url} settings={settings} />
          <DeleteQueueButton instance={instance} queue={queue} url={url} onDeleted={onDeleted} />
        </div>
      </div>
      <Counts state={state} />
      <Tabs value={tab} onValueChange={(next) => isQueueTab(next) && onTab(next)}>
        <TabsList aria-label="Queue tabs">
          {queueTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="messages" className="pt-3">
          <MessagesTab instance={instance} queue={queue} state={state} onOpenQueue={onOpenQueue} />
        </TabsContent>
        <TabsContent value="settings" className="pt-3">
          <SettingsTab queue={queue} state={state} onOpenQueue={onOpenQueue} />
        </TabsContent>
        <TabsContent value="dead-letter" className="pt-3">
          <DeadLetterTab
            instance={instance}
            queue={queue}
            state={state}
            onOpenQueue={onOpenQueue}
          />
        </TabsContent>
        <TabsContent value="consumers" className="pt-3">
          <ConsumersTab instance={instance} arn={state.arn} />
        </TabsContent>
        <TabsContent value="tags" className="pt-3">
          <TagsTab instance={instance} queue={queue} url={url} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** The three counts, polled with the queue: the tabs below don't hide them. */
function Counts({ state }: { state: QueueState }) {
  const counts = [
    { label: "Available", value: state.available },
    { label: "In flight", value: state.inFlight },
    { label: "Delayed", value: state.delayed },
  ]
  return (
    <dl aria-label="Messages" className="grid grid-cols-3 gap-3 sm:max-w-md">
      {counts.map((count) => (
        <div key={count.label} className="rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">{count.label}</dt>
          <dd className="text-lg font-medium tabular-nums">{count.value}</dd>
        </div>
      ))}
      <p className="col-span-3 text-xs text-muted-foreground">
        {state.fifo ? "FIFO queue. " : ""}Received messages stay in flight for{" "}
        {durationLabel(state.visibilityTimeout)} by default; messages are kept{" "}
        {durationLabel(state.retentionSeconds)}.
      </p>
    </dl>
  )
}

function PurgeButton({ instance, queue, url }: { instance: string; queue: string; url: string }) {
  const purge = usePurgeQueue(instance)
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Purge ${queue}?`}
      description="Every message in the queue is deleted, in flight ones too. SQS allows one purge a minute."
      confirmLabel="Purge"
      agentConfirm={`Deletes every message in queue ${queue}`}
      done={`Purged ${queue}`}
      failed={`Couldn't purge ${queue}`}
      onConfirm={() => purge.mutateAsync(url)}
    >
      <EraserIcon data-icon="inline-start" />
      Purge
    </ConfirmButton>
  )
}

function DeleteQueueButton({
  instance,
  queue,
  url,
  onDeleted,
}: {
  instance: string
  queue: string
  url: string
  onDeleted: () => void
}) {
  const remove = useDeleteQueue(instance)
  return (
    <ConfirmButton
      trigger={<Button variant="destructive" />}
      title={`Delete queue ${queue}?`}
      description="Its messages are deleted with it. AWS doesn't let a queue of the same name be created again for 60 seconds; this instance does at once."
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes queue ${queue} and its messages`}
      done={`Deleted queue ${queue}`}
      failed={`Couldn't delete queue ${queue}`}
      onConfirm={async () => {
        await remove.mutateAsync(url)
        onDeleted()
      }}
    >
      <Trash2Icon data-icon="inline-start" />
      Delete queue
    </ConfirmButton>
  )
}
