import type { ReactNode } from "react"

import type { QueueState } from "@/api/sqs/client"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import { formatDate, sizeLabel } from "@/lib/format"
import { durationLabel } from "./labels"

type Row = { label: string; value: ReactNode }

/**
 * A queue's settings, read-only, grouped as AWS's console groups them; Edit
 * settings above the tabs changes them. Read from the attributes the page polls.
 */
export function SettingsTab({
  queue,
  state,
  onOpenQueue,
}: {
  queue: string
  state: QueueState
  onOpenQueue: (name: string) => void
}) {
  const { settings } = state
  const configuration: Row[] = [
    { label: "Visibility timeout", value: durationLabel(settings.visibilityTimeout) },
    { label: "Message retention", value: durationLabel(settings.retentionSeconds) },
    { label: "Delivery delay", value: durationLabel(settings.delaySeconds) },
    { label: "Maximum message size", value: sizeLabel(settings.maximumMessageSize) },
    { label: "Receive message wait time", value: durationLabel(settings.receiveWaitSeconds) },
  ]
  const fifo: Row[] = [
    { label: "Content-based deduplication", value: onOff(settings.contentBasedDeduplication) },
    { label: "Deduplication scope", value: settings.deduplicationScope ?? "—" },
    { label: "Throughput limit", value: settings.fifoThroughputLimit ?? "—" },
  ]
  const deadLetter: Row[] = [
    {
      label: "Dead-letter queue",
      value: settings.deadLetter ? (
        <Button
          variant="link"
          size="xs"
          className="h-auto px-0"
          onClick={() => onOpenQueue(settings.deadLetter?.name ?? "")}
        >
          {settings.deadLetter.name}
        </Button>
      ) : (
        "None"
      ),
    },
    ...(settings.deadLetter
      ? [{ label: "Maximum receives", value: String(settings.deadLetter.maxReceiveCount) }]
      : []),
    {
      label: "Redrive allow policy",
      value: settings.redriveAllowPolicy ? (
        <Json text={settings.redriveAllowPolicy} />
      ) : (
        "Any queue may use this one as its dead-letter queue"
      ),
    },
  ]
  const encryption: Row[] = [
    { label: "SQS-managed encryption (SSE-SQS)", value: onOff(settings.sqsManagedSse) },
    { label: "KMS key", value: settings.kmsKeyId ?? "—" },
    ...(settings.kmsDataKeyReuseSeconds === undefined
      ? []
      : [{ label: "Data key reuse", value: durationLabel(settings.kmsDataKeyReuseSeconds) }]),
  ]
  const details: Row[] = [
    { label: "ARN", value: <Copyable text={settings.arn} what="queue ARN" /> },
    { label: "URL", value: <Copyable text={state.url} what="queue URL" /> },
    { label: "Created", value: settings.created ? formatDate(settings.created) : "—" },
    { label: "Last modified", value: settings.modified ? formatDate(settings.modified) : "—" },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Group title="Configuration" rows={configuration} />
      {settings.fifo && <Group title="FIFO" rows={fifo} />}
      <Group title="Dead-letter queue" rows={deadLetter} />
      <section aria-labelledby="access-policy-title" className="flex flex-col gap-2">
        <h2 id="access-policy-title" className="font-heading font-medium">
          Access policy
        </h2>
        {settings.policy ? (
          <Json text={settings.policy} />
        ) : (
          <p className="text-sm text-muted-foreground">
            None: only {queue}&apos;s own account may use it.
          </p>
        )}
      </section>
      <Group title="Encryption" rows={encryption} />
      <Group title="Details" rows={details} />
    </div>
  )
}

function onOff(on: boolean): string {
  return on ? "On" : "Off"
}

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="font-heading font-medium">{title}</h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Json({ text }: { text: string }) {
  return (
    <pre className="max-h-80 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">
      {text}
    </pre>
  )
}

function Copyable({ text, what }: { text: string; what: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="truncate font-mono text-xs">{text}</span>
      <CopyButton text={text} what={what} />
    </span>
  )
}
