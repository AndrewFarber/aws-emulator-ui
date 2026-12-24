import { InboxIcon, MailIcon, MessageSquareIcon, Trash2Icon } from "lucide-react"

import { useClearInbox, useInbox, useSwitchCapture } from "@/api/inbox"
import type { CaptureStatus, InboxMessage, PoolCapture } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { CopyButton } from "@/components/copy-button"
import { useInstance } from "@/components/instance-provider"
import { ListSkeleton } from "@/components/list-skeleton"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { captureErrorTitle, captureSummary, flowLabel, secretLabel } from "./inbox-data"

/**
 * The instance's inbox: every code and temporary password Cognito would have
 * sent by email or SMS. The emulator delivers nothing, so capture forwards
 * them here (ontology rule 15).
 */
export function InboxPage() {
  const instance = useInstance()
  const inbox = useInbox(instance)

  return (
    <section className="flex flex-col gap-4" aria-labelledby="inbox-title">
      <PageBreadcrumb crumbs={[{ label: "Inbox" }]} />
      <div className="flex flex-col gap-2">
        <h1 id="inbox-title" className="font-heading text-lg font-medium">
          Inbox
        </h1>
        <p className="text-sm text-muted-foreground">
          The codes and temporary passwords Cognito would have sent by email or SMS. The emulator
          delivers nothing, so capture forwards them here. They&apos;re kept until the app quits.
        </p>
      </div>
      {inbox.isPending && <ListSkeleton />}
      {inbox.isError && <CallFailed error={inbox.error}>Couldn&apos;t read the inbox</CallFailed>}
      {inbox.data && (
        <>
          <CaptureSection instance={instance} capture={inbox.data.capture} />
          <MessagesSection
            instance={instance}
            messages={inbox.data.messages}
            pools={inbox.data.capture.pools}
          />
        </>
      )}
    </section>
  )
}

function CaptureSection({ instance, capture }: { instance: string; capture: CaptureStatus }) {
  const switchCapture = useSwitchCapture(instance)
  const notCaptured = capture.pools.filter((pool) => !pool.captured)

  async function onSwitch(on: boolean) {
    try {
      await switchCapture.mutateAsync(on)
    } catch (err) {
      toast.error(on ? "Couldn't switch capture on" : "Couldn't switch capture off", {
        description: errorMessage(err),
      })
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {capture.switchable && (
          <Switch
            aria-label="Capture on this instance"
            checked={capture.state !== "off"}
            disabled={switchCapture.isPending}
            onCheckedChange={onSwitch}
          />
        )}
        <span>{captureSummary(capture)}</span>
      </div>
      {capture.switchable && (
        <p className="text-sm text-muted-foreground">
          This instance is external, so capture is on only while you want it. In each region with a
          user pool it creates a KMS key, an SQS queue and a Lambda function, with one IAM role for
          them all, each named aws-emulator-ui-inbox, and points the region&apos;s user pools&apos;
          custom sender triggers at them; switching it off removes them all.
        </p>
      )}
      {capture.error && (
        <Alert variant="destructive">
          <AlertTitle>{captureErrorTitle(capture)}</AlertTitle>
          <AlertDescription>
            {capture.error}
            {capture.state === "off" && capture.switchable && (
              <Button
                variant="outline"
                size="sm"
                className="mt-2"
                disabled={switchCapture.isPending}
                onClick={() => onSwitch(false)}
              >
                Retry switching off
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {notCaptured.length > 0 && <NotCaptured pools={notCaptured} />}
    </div>
  )
}

function NotCaptured({ pools }: { pools: PoolCapture[] }) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="text-muted-foreground">Not captured:</span>
      <ul className="flex flex-col gap-1">
        {pools.map((pool) => (
          <li key={pool.userPoolId}>
            <span className="font-medium">{pool.name}</span>{" "}
            <span className="text-muted-foreground">
              ({pool.userPoolId}, {pool.region}): {pool.reason}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function MessagesSection({
  instance,
  messages,
  pools,
}: {
  instance: string
  messages: InboxMessage[]
  pools: PoolCapture[]
}) {
  const clear = useClearInbox(instance)
  const poolName = (id: string) => pools.find((pool) => pool.userPoolId === id)?.name ?? id

  if (messages.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle>No messages yet</EmptyTitle>
          <EmptyDescription>
            Sign a user up, reset a password or invite a user, and the code appears here.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          disabled={clear.isPending}
          onClick={() => clear.mutate()}
        >
          <Trash2Icon data-icon="inline-start" />
          Clear the inbox
        </Button>
      </div>
      <Table aria-label="Messages">
        <TableHeader>
          <TableRow>
            <TableHead>Received</TableHead>
            <TableHead>User pool</TableHead>
            <TableHead>User</TableHead>
            <TableHead>Flow</TableHead>
            <TableHead>Sent to</TableHead>
            <TableHead>Code</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {messages.map((message) => (
            <TableRow key={message.id}>
              <TableCell className="whitespace-nowrap">{formatDate(message.received)}</TableCell>
              <TableCell>
                {poolName(message.userPoolId)}
                {/* Capture follows each pool's region (rule 15). */}
                <span className="block text-muted-foreground text-xs">{message.region}</span>
              </TableCell>
              <TableCell>{message.userName}</TableCell>
              <TableCell>{flowLabel(message.trigger)}</TableCell>
              <TableCell>
                <Destination message={message} />
              </TableCell>
              <TableCell>
                <Secret message={message} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function Destination({ message }: { message: InboxMessage }) {
  const Icon = message.medium === "sms" ? MessageSquareIcon : MailIcon
  const medium = message.medium === "sms" ? "SMS" : "Email"
  return (
    <span className="flex items-center gap-2">
      <Icon className="size-4 text-muted-foreground" aria-label={medium} />
      {message.destination ?? <span className="text-muted-foreground">unknown</span>}
    </span>
  )
}

function Secret({ message }: { message: InboxMessage }) {
  if (message.code === undefined) {
    return <span className="text-destructive">{message.error ?? "No code"}</span>
  }
  return (
    <span className="flex items-center gap-1">
      <code className="font-mono">{message.code}</code>
      <CopyButton text={message.code} what={secretLabel(message)} />
    </span>
  )
}
