import { PauseIcon, PlayIcon, RefreshCwIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { type ReadRequest, useStreamReader, viewerLimit } from "@/api/kinesis/reader"
import {
  type Decoded,
  decode,
  type StartingPosition,
  type StreamRecord,
} from "@/api/kinesis/records"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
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
import { errorMessage, formatDate } from "@/lib/format"

const positions: { value: StartingPosition; label: string }[] = [
  { value: "TRIM_HORIZON", label: "Oldest record (trim horizon)" },
  { value: "LATEST", label: "New records only (latest)" },
  { value: "AT_TIMESTAMP", label: "From a time" },
]

/**
 * Every shard's records, merged in the order they arrived, from a starting
 * position; Follow reads on every 2 s. Unlike AWS's viewer, which reads one
 * shard, nothing has to be picked. Data shows decoded: gzip, text, JSON.
 */
export function DataViewer({ instance, stream }: { instance: string; stream: string }) {
  const [position, setPosition] = useState<StartingPosition>("TRIM_HORIZON")
  const [time, setTime] = useState("")
  const [request, setRequest] = useState<ReadRequest>({
    position: "TRIM_HORIZON",
    follow: false,
    run: 0,
  })
  const reading = useStreamReader(instance, stream, request)
  const [open, setOpen] = useState<string>()
  const opened = reading.records.find((r) => `${r.shardId}/${r.sequenceNumber}` === open)

  function read() {
    setRequest((r) => ({
      position,
      ...(position === "AT_TIMESTAMP" && time && { timestamp: new Date(time).toISOString() }),
      follow: r.follow,
      run: r.run + 1,
    }))
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-64">
          <FieldLabel>Starting position</FieldLabel>
          <Select
            value={position}
            onValueChange={(next) => setPosition((next as StartingPosition) ?? "TRIM_HORIZON")}
          >
            <SelectTrigger aria-label="Starting position" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {positions.map((p) => (
                <SelectItem key={p.value} value={p.value} label={p.label}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {position === "AT_TIMESTAMP" && (
          <Input
            aria-label="From"
            type="datetime-local"
            className="w-56"
            value={time}
            onValueChange={(value) => setTime(value)}
          />
        )}
        <Button variant="outline" onClick={read}>
          <RefreshCwIcon data-icon="inline-start" />
          Read
        </Button>
        <Button
          variant={request.follow ? "default" : "outline"}
          onClick={() => setRequest((r) => ({ ...r, follow: !r.follow }))}
        >
          {request.follow ? (
            <PauseIcon data-icon="inline-start" />
          ) : (
            <PlayIcon data-icon="inline-start" />
          )}
          {request.follow ? "Pause" : "Follow"}
        </Button>
        <span role="status" className="text-sm text-muted-foreground">
          {reading.ready
            ? `${reading.records.length} records from ${reading.shards} shards${request.follow ? ", following" : ""}.`
            : "Reading…"}
          {reading.records.length >= viewerLimit && ` The newest ${viewerLimit} are kept.`}
        </span>
      </div>
      {reading.error !== undefined && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t read the stream</AlertTitle>
          <AlertDescription>{errorMessage(reading.error)}</AlertDescription>
        </Alert>
      )}
      {!reading.ready ? (
        <Skeleton className="h-32" />
      ) : reading.records.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No records{request.position === "LATEST" ? " since the read started" : ""}. Put some with
          Put records, or Follow to see them arrive.
        </p>
      ) : (
        <Table aria-label="Records">
          <TableHeader>
            <TableRow>
              <TableHead>Arrived</TableHead>
              <TableHead>Shard</TableHead>
              <TableHead>Partition key</TableHead>
              <TableHead>Data</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reading.records.map((record) => {
              const id = `${record.shardId}/${record.sequenceNumber}`
              return (
                <TableRow key={id} data-state={open === id ? "selected" : undefined}>
                  <TableCell className="text-sm whitespace-nowrap">
                    {record.arrived ? formatDate(record.arrived) : "—"}
                  </TableCell>
                  <TableCell className="font-mono text-xs" title={record.sequenceNumber}>
                    {record.shardId.replace("shardId-", "")}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{record.partitionKey}</TableCell>
                  <TableCell className="max-w-xl">
                    <Button
                      variant="link"
                      size="xs"
                      className="h-auto max-w-full justify-start truncate px-0 font-mono"
                      aria-label={`Open record ${record.sequenceNumber}`}
                      onClick={() => setOpen(id)}
                    >
                      <DataPreview data={record.data} />
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
      {opened && <RecordPanel record={opened} />}
    </div>
  )
}

/** A record's data decoded; decompressing gzip is asynchronous, so it fills in. */
function useDecoded(data: string): Decoded | undefined {
  const [decoded, setDecoded] = useState<Decoded>()
  useEffect(() => {
    let current = true
    decode(data).then((d) => current && setDecoded(d))
    return () => {
      current = false
    }
  }, [data])
  return decoded
}

function DataPreview({ data }: { data: string }) {
  const decoded = useDecoded(data)
  if (!decoded) return <span>…</span>
  const text = decoded.text ?? `${decoded.bytes} bytes of binary`
  return (
    <span className="flex items-center gap-2 truncate">
      {decoded.gzipped && <Badge variant="outline">gzip</Badge>}
      <span className="truncate">{text.replace(/\s+/g, " ")}</span>
    </span>
  )
}

function RecordPanel({ record }: { record: StreamRecord }) {
  const decoded = useDecoded(record.data)
  const shown = decoded?.json ?? decoded?.text ?? record.data
  return (
    <section
      aria-label={`Record ${record.sequenceNumber}`}
      className="flex flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Record</span>
        <span className="font-mono text-xs text-muted-foreground">{record.sequenceNumber}</span>
        <CopyButton text={record.sequenceNumber} what="sequence number" />
        {decoded?.gzipped && <Badge variant="outline">gzip, shown decompressed</Badge>}
        {decoded?.json !== undefined && <Badge variant="outline">JSON</Badge>}
        {decoded && decoded.text === undefined && (
          <Badge variant="outline">binary, as base64</Badge>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Partition key <span className="font-mono text-xs">{record.partitionKey}</span> ·{" "}
        {record.shardId} · {decoded?.bytes ?? "…"} bytes
      </p>
      <div className="flex items-center gap-1">
        <CopyButton text={shown} what="the record's data" />
      </div>
      <pre className="max-h-96 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">
        {shown}
      </pre>
    </section>
  )
}
