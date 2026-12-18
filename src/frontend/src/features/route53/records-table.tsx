import { decodeDnsName, isApexDefault, type ResourceRecord } from "@/api/route53/client"
import { useDeleteRecord, useResourceRecords } from "@/api/route53/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import { isEditable, RecordDialog } from "./record-dialog"

/**
 * A zone's records, with add, edit and delete. The apex SOA and NS stay:
 * Route 53 deletes them only with the zone. Alias records and records with a
 * routing policy are shown, not changed.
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
            <TableHead>Name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead className="text-right">TTL</TableHead>
            <TableHead>Values</TableHead>
            <TableHead className="w-20">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {records.data.map((r) => (
            <RecordRow
              key={`${r.name} ${r.type} ${r.setIdentifier ?? ""}`}
              instance={instance}
              zone={zone}
              zoneName={zoneName}
              record={r}
            />
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="records-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="records-title" className="font-heading font-medium">
          Records
        </h2>
        <RecordDialog instance={instance} zone={zone} zoneName={zoneName} />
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
}: {
  instance: string
  zone: string
  zoneName: string
  record: ResourceRecord
}) {
  const remove = useDeleteRecord(instance, zone)
  const name = decodeDnsName(record.name)
  const kept = isApexDefault(record, zoneName)
  const changeable = !kept && isEditable(record)

  return (
    <TableRow>
      <TableCell className="font-mono text-xs break-all">
        {name}
        {record.setIdentifier && (
          <span className="block font-sans text-muted-foreground">
            Set ID {record.setIdentifier}
          </span>
        )}
      </TableCell>
      <TableCell>{record.type}</TableCell>
      <TableCell className="text-right tabular-nums">{record.ttl ?? "—"}</TableCell>
      <TableCell className="font-mono text-xs break-all whitespace-pre-line">
        {record.alias ? (
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-sans">
              Alias
            </Badge>
            {record.alias.dnsName}
          </span>
        ) : (
          record.values.join("\n")
        )}
      </TableCell>
      <TableCell>
        {changeable && (
          <span className="flex items-center gap-1">
            <RecordDialog instance={instance} zone={zone} zoneName={zoneName} record={record} />
            <ConfirmDelete
              what={`${record.type} record ${name}`}
              onConfirm={() => remove.mutateAsync(record)}
            />
          </span>
        )}
      </TableCell>
    </TableRow>
  )
}
