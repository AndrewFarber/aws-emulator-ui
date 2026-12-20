import { useNavigate } from "@tanstack/react-router"
import { ExternalLinkIcon, FileTextIcon, XIcon } from "lucide-react"
import { useState } from "react"

import type { CloudTrailEvent, TrailDetails } from "@/api/cloudtrail/client"
import { fileName, folderOf, type LogFileDay } from "@/api/cloudtrail/log-files"
import { useLogFile, useLogFileDays, useLogFiles } from "@/api/cloudtrail/queries"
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
import { errorMessage, formatDate, formatFileSize } from "@/lib/format"
import { formatEventTime } from "./labels"

/**
 * What the trail delivered to S3: its log files by day, newest first, and one
 * opened as its records. Read again every 30 seconds while the trail is logging.
 */
export function TrailLogFiles({
  instance,
  trail,
  logging,
}: {
  instance: string
  trail: TrailDetails
  logging: boolean
}) {
  const days = useLogFileDays(instance, trail, logging)
  const [picked, setPicked] = useState<string | undefined>(undefined)
  const dayList = days.data ?? []
  // The newest day until one is picked, so new days show up on their own.
  const day = dayList.find((d) => d.day === picked) ?? dayList[0]

  let body: React.ReactNode
  if (days.isPending) {
    body = <Skeleton className="h-16" />
  } else if (days.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list the trail's log files</AlertTitle>
        <AlertDescription>{errorMessage(days.error)}</AlertDescription>
      </Alert>
    )
  } else if (!day) {
    body = (
      <p className="text-sm text-muted-foreground">
        No log files in {trail.bucket} yet.{" "}
        {logging
          ? "AWS delivers one about five minutes after a call; this list checks every 30 seconds."
          : "Start logging, then make a call: the trail delivers log files only while it's logging."}
      </p>
    )
  } else {
    body = <DayFiles instance={instance} bucket={trail.bucket} day={day} logging={logging} />
  }

  return (
    <section aria-labelledby="log-files-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="log-files-title" className="font-heading font-medium">
          Log files
        </h2>
        {dayList.length > 0 && day && (
          <Select value={day.day} onValueChange={(next) => setPicked(next ?? undefined)}>
            <SelectTrigger aria-label="Day" className="w-40" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {dayList.map((d) => (
                <SelectItem key={d.day} value={d.day} label={d.day}>
                  {d.day}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {body}
    </section>
  )
}

function DayFiles({
  instance,
  bucket,
  day,
  logging,
}: {
  instance: string
  bucket: string
  day: LogFileDay
  logging: boolean
}) {
  const files = useLogFiles(instance, bucket, day.folders, logging)
  const [opened, setOpened] = useState<string | undefined>(undefined)

  if (files.isPending) {
    return <Skeleton className="h-16" />
  }
  if (files.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list the log files of {day.day}</AlertTitle>
        <AlertDescription>{errorMessage(files.error)}</AlertDescription>
      </Alert>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <Table aria-label="Log files">
        <TableHeader>
          <TableRow>
            <TableHead>Delivered</TableHead>
            <TableHead>File</TableHead>
            <TableHead className="text-right">Size</TableHead>
            <TableHead className="w-40">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {files.data.map((file) => (
            <TableRow key={file.key} data-state={file.key === opened ? "selected" : undefined}>
              <TableCell className="whitespace-nowrap text-muted-foreground">
                {formatDate(file.modified)}
              </TableCell>
              <TableCell className="max-w-96 font-mono text-xs break-all">
                {fileName(file.key)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatFileSize(file.size)}</TableCell>
              <TableCell>
                <div className="flex items-center justify-end gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Open log file ${fileName(file.key)}`}
                    onClick={() => setOpened(file.key)}
                  >
                    <FileTextIcon data-icon="inline-start" />
                    Open
                  </Button>
                  <OpenInS3 bucket={bucket} fileKey={file.key} />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {opened && (
        <LogFileRecords
          key={opened}
          instance={instance}
          bucket={bucket}
          fileKey={opened}
          onClose={() => setOpened(undefined)}
        />
      )}
    </div>
  )
}

/** Opens the log file in the S3 console, with its folder listed and the file in its panel. */
function OpenInS3({ bucket, fileKey }: { bucket: string; fileKey: string }) {
  const navigate = useNavigate()
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={`Open log file ${fileName(fileKey)} in S3`}
      onClick={() =>
        navigate({
          to: "/s3/$bucket",
          params: { bucket },
          search: { prefix: folderOf(fileKey), key: fileKey },
        })
      }
    >
      <ExternalLinkIcon data-icon="inline-start" />
      S3
    </Button>
  )
}

/** A log file's records, unzipped, as the event history lists events; each expands to its JSON. */
function LogFileRecords({
  instance,
  bucket,
  fileKey,
  onClose,
}: {
  instance: string
  bucket: string
  fileKey: string
  onClose: () => void
}) {
  const file = useLogFile(instance, bucket, fileKey)

  let body: React.ReactNode
  if (file.isPending) {
    body = <Skeleton className="h-16" />
  } else if (file.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the log file</AlertTitle>
        <AlertDescription>{errorMessage(file.error)}</AlertDescription>
      </Alert>
    )
  } else if (file.data.kind === "tooLarge") {
    body = (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">
          It's {formatFileSize(file.data.size)}; files over 1 MiB aren't read here.
        </span>
        <OpenInS3 bucket={bucket} fileKey={fileKey} />
      </div>
    )
  } else if (file.data.events.length === 0) {
    body = <p className="text-sm text-muted-foreground">The file holds no records.</p>
  } else {
    body = <RecordList events={file.data.events} />
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 font-mono text-xs break-all">{fileName(fileKey)}</h3>
        <Button variant="ghost" size="icon-sm" aria-label="Close the log file" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      {body}
    </div>
  )
}

function RecordList({ events }: { events: CloudTrailEvent[] }) {
  return (
    <Table aria-label="Log file records">
      <TableHeader>
        <TableRow>
          <TableHead>Time</TableHead>
          <TableHead>Event</TableHead>
          <TableHead>Username</TableHead>
          <TableHead>Error</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {events.map((event, i) => (
          <TableRow
            // biome-ignore lint/suspicious/noArrayIndexKey: a record may lack an event ID; the file never changes
            key={`${event.id}-${i}`}
            className={event.errorCode ? "bg-destructive/5" : undefined}
          >
            <TableCell className="align-top whitespace-nowrap text-muted-foreground">
              {formatEventTime(event.time)}
            </TableCell>
            <TableCell className="max-w-96 align-top">
              <details>
                <summary className="cursor-pointer">
                  <span className="font-medium">{event.name}</span>{" "}
                  <span className="font-mono text-xs text-muted-foreground">{event.source}</span>
                </summary>
                <pre className="mt-2 max-h-72 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
                  {event.json}
                </pre>
              </details>
            </TableCell>
            <TableCell className="align-top">{event.username ?? "—"}</TableCell>
            <TableCell className="align-top">
              {event.errorCode ? <Badge variant="destructive">{event.errorCode}</Badge> : "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
