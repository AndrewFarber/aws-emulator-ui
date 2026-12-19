import { FileTextIcon, SearchCheckIcon } from "lucide-react"
import { useId, useState } from "react"

import {
  decodeDnsName,
  isApexDefault,
  type RecordType,
  type ResourceRecord,
  recordTypes,
} from "@/api/route53/client"
import {
  useDeleteRecord,
  useDeleteRecords,
  useResourceRecords,
  useTestDnsAnswer,
} from "@/api/route53/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { ImportRecordsDialog } from "./import-records-dialog"
import { isEditable, RecordDialog } from "./record-dialog"
import { aliasService, recordMatches, routingOf, zoneFile } from "./zone-file"

/** A record's key in the table: its name, type and set identifier. */
function recordKey(r: ResourceRecord): string {
  return `${r.name} ${r.type} ${r.setIdentifier ?? ""}`
}

/**
 * A zone's records: filter, add, edit, delete (one or several), test each,
 * import BIND lines and copy the zone as BIND. The apex SOA and NS stay:
 * Route 53 deletes them only with the zone. Alias records and records with a
 * routing policy are shown whole, not edited.
 */
export function RecordsTable({
  instance,
  zone,
  zoneName,
}: {
  instance: string
  zone: string
  zoneName: string
}) {
  const records = useResourceRecords(instance, zone)
  const deleteRecords = useDeleteRecords(instance, zone)
  const [filter, setFilter] = useState("")
  const [type, setType] = useState("any")
  const [picked, setPicked] = useState<string[]>([])
  const filterId = useId()

  const all = records.data ?? []
  const shown = all.filter((r) => recordMatches(r, filter, type === "any" ? "" : type))
  const removable = all.filter((r) => !isApexDefault(r, zoneName))
  const chosen = removable.filter((r) => picked.includes(recordKey(r)))

  async function onExport() {
    try {
      await navigator.clipboard.writeText(zoneFile(all, zoneName))
    } catch (err) {
      toast.error("Couldn't copy to the clipboard", { description: errorMessage(err) })
      return
    }
    toast.success(`Copied ${all.length} records as BIND lines`)
  }

  async function onDelete(list: ResourceRecord[]) {
    await deleteRecords.mutateAsync(list)
    setPicked([])
  }

  let body: React.ReactNode
  if (records.isPending) {
    body = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  } else if (records.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list records</AlertTitle>
        <AlertDescription>{errorMessage(records.error)}</AlertDescription>
      </Alert>
    )
  } else {
    body = (
      <Table aria-label="Records">
        <TableHeader>
          <TableRow>
            <TableHead className="w-8">
              <span className="sr-only">Pick</span>
            </TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead className="text-right">TTL</TableHead>
            <TableHead>Values</TableHead>
            <TableHead className="w-32">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((r) => (
            <RecordRow
              key={recordKey(r)}
              instance={instance}
              zone={zone}
              zoneName={zoneName}
              record={r}
              picked={picked.includes(recordKey(r))}
              onPick={(on) =>
                setPicked((list) =>
                  on ? [...list, recordKey(r)] : list.filter((key) => key !== recordKey(r)),
                )
              }
            />
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="records-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="records-title" className="font-heading font-medium">
          Records
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={all.length === 0} onClick={() => void onExport()}>
            <FileTextIcon data-icon="inline-start" />
            Export BIND
          </Button>
          <ImportRecordsDialog instance={instance} zone={zone} zoneName={zoneName} />
          <RecordDialog instance={instance} zone={zone} zoneName={zoneName} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Field className="max-w-xs">
          <FieldLabel htmlFor={filterId} className="sr-only">
            Filter records
          </FieldLabel>
          <Input
            id={filterId}
            type="search"
            placeholder="Filter by name or value"
            value={filter}
            onValueChange={(next) => setFilter(next)}
          />
        </Field>
        <Select value={type} onValueChange={(next) => setType((next as string | null) ?? "any")}>
          <SelectTrigger aria-label="Record type" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any" label="Any type">
              Any type
            </SelectItem>
            {["SOA", ...recordTypes].map((t) => (
              <SelectItem key={t} value={t} label={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex flex-wrap gap-2">
          {chosen.length > 0 && (
            <ConfirmButton
              trigger={<Button variant="outline" />}
              title={`Delete ${chosen.length} records?`}
              description="In one change: all of them go, or none if Route 53 refuses one."
              confirmLabel="Delete"
              agentConfirm={`Deletes ${chosen.length} DNS records`}
              done={`Deleted ${chosen.length} records`}
              failed="Couldn't delete the records"
              onConfirm={() => onDelete(chosen)}
            >
              Delete selected
            </ConfirmButton>
          )}
          {removable.length > 0 && (
            <ConfirmButton
              trigger={<Button variant="outline" />}
              title={`Empty ${zoneName}?`}
              description={`Deletes its ${removable.length} records in one change; the zone, its SOA and NS stay.`}
              confirmLabel="Empty"
              agentConfirm={`Deletes every record of hosted zone ${zoneName}`}
              done={`Emptied ${zoneName}`}
              failed={`Couldn't empty ${zoneName}`}
              onConfirm={() => onDelete(removable)}
            >
              Empty zone
            </ConfirmButton>
          )}
        </div>
      </div>
      {body}
    </section>
  )
}

function RecordRow({
  instance,
  zone,
  zoneName,
  record,
  picked,
  onPick,
}: {
  instance: string
  zone: string
  zoneName: string
  record: ResourceRecord
  picked: boolean
  onPick: (on: boolean) => void
}) {
  const remove = useDeleteRecord(instance, zone)
  const name = decodeDnsName(record.name)
  const kept = isApexDefault(record, zoneName)
  const changeable = !kept && isEditable(record)
  const routing = routingOf(record)

  return (
    <TableRow>
      <TableCell>
        {!kept && (
          <Checkbox
            aria-label={`Pick ${record.type} record ${name}`}
            checked={picked}
            onCheckedChange={(on) => onPick(on === true)}
          />
        )}
      </TableCell>
      <TableCell className="font-mono text-xs break-all">
        <span className="inline-flex items-center gap-1">
          {name}
          <CopyButton text={name} what={`name ${name}`} />
        </span>
        {(record.setIdentifier || routing) && (
          <span className="block font-sans text-muted-foreground">
            {record.setIdentifier && `Set ID ${record.setIdentifier}`}
            {record.setIdentifier && routing && " · "}
            {routing}
          </span>
        )}
      </TableCell>
      <TableCell>{record.type}</TableCell>
      <TableCell className="text-right tabular-nums">{record.ttl ?? "—"}</TableCell>
      <TableCell className="font-mono text-xs break-all whitespace-pre-line">
        {record.alias ? (
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-sans">
              Alias · {aliasService(record.alias, zone)}
            </Badge>
            {record.alias.dnsName}
          </span>
        ) : (
          record.values.join("\n")
        )}
      </TableCell>
      <TableCell>
        <span className="flex items-center justify-end gap-1">
          {(recordTypes as readonly string[]).includes(record.type) && (
            <TestRecordButton
              instance={instance}
              zone={zone}
              name={name}
              type={record.type as RecordType}
            />
          )}
          {changeable && (
            <>
              <RecordDialog instance={instance} zone={zone} zoneName={zoneName} record={record} />
              <ConfirmDelete
                what={`${record.type} record ${name}`}
                onConfirm={() => remove.mutateAsync(record)}
              />
            </>
          )}
        </span>
      </TableCell>
    </TableRow>
  )
}

/** Asks Route 53's DNS for the record's name and type, and says what it answered. */
function TestRecordButton({
  instance,
  zone,
  name,
  type,
}: {
  instance: string
  zone: string
  name: string
  type: RecordType
}) {
  const test = useTestDnsAnswer(instance, zone)
  async function onTest() {
    try {
      const answer = await test.mutateAsync({ name, type })
      toast.success(`${name} ${type}: ${answer.responseCode}`, {
        description: answer.recordData.join(", ") || "No data",
      })
    } catch (err) {
      toast.error(`Couldn't test ${name}`, { description: errorMessage(err) })
    }
  }
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Test ${type} record ${name}`}
      disabled={test.isPending}
      onClick={() => void onTest()}
    >
      <SearchCheckIcon />
    </Button>
  )
}
