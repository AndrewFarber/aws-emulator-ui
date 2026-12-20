import { useNavigate } from "@tanstack/react-router"
import { TableIcon } from "lucide-react"
import { useState } from "react"

import { billingLabel, type Table as DynamoTable, keyLabel } from "@/api/dynamodb/map"
import { useDeleteTable, useTableNames, useTables } from "@/api/dynamodb/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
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
import { CreateTableDialog } from "./create-table-dialog"

export function TablesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openTable = (table: string) =>
    navigate({ to: "/dynamodb/tables/$table", params: { table } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="tables-title">
      <PageBreadcrumb crumbs={[{ label: "DynamoDB" }, { label: "Tables" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="tables-title" className="font-heading text-lg font-medium">
          DynamoDB tables
        </h1>
        {instance && <CreateTableDialog instance={instance} onCreated={openTable} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <TableList instance={instance} onOpen={openTable} />}
    </section>
  )
}

function TableList({ instance, onOpen }: { instance: string; onOpen: (table: string) => void }) {
  const names = useTableNames(instance)
  const [filter, setFilter] = useState("")

  if (names.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (names.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list tables</AlertTitle>
        <AlertDescription>{errorMessage(names.error)}</AlertDescription>
      </Alert>
    )
  }
  if (names.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TableIcon />
          </EmptyMedia>
          <EmptyTitle>No tables yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const needle = filter.trim().toLowerCase()
  const shown = names.data.filter((name) => name.toLowerCase().includes(needle))
  return (
    <div className="flex flex-col gap-3">
      <Input
        aria-label="Filter tables"
        placeholder="Filter by name"
        className="sm:max-w-xs"
        value={filter}
        onValueChange={(value) => setFilter(value)}
      />
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">No table&apos;s name contains “{filter}”.</p>
      ) : (
        <DescribedTables instance={instance} names={shown} onOpen={onOpen} />
      )}
    </div>
  )
}

/** The listed tables, one DescribeTable each, for their keys, indexes and modes. */
function DescribedTables({
  instance,
  names,
  onOpen,
}: {
  instance: string
  names: string[]
  onOpen: (table: string) => void
}) {
  const tables = useTables(instance, names)
  const deleteTable = useDeleteTable(instance)
  return (
    <Table aria-label="Tables">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Key</TableHead>
          <TableHead className="text-right">Indexes</TableHead>
          <TableHead>Capacity</TableHead>
          <TableHead>Stream</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {names.map((name, i) => {
          const read = tables[i]
          const t: DynamoTable | undefined = read?.data
          const missing = read?.isError ? "—" : "…"
          return (
            <TableRow key={name}>
              <TableCell>
                <Button variant="link" className="h-auto px-0" onClick={() => onOpen(name)}>
                  {name}
                </Button>
              </TableCell>
              <TableCell>
                {t ? (
                  <Badge variant={t.status === "ACTIVE" ? "secondary" : "outline"}>
                    {t.status}
                  </Badge>
                ) : (
                  missing
                )}
              </TableCell>
              <TableCell className="font-mono text-xs">{t ? keyLabel(t.keys) : missing}</TableCell>
              <TableCell className="text-right tabular-nums">
                {t ? t.indexes.length : missing}
              </TableCell>
              <TableCell>{t ? billingLabel(t.billingMode) : missing}</TableCell>
              <TableCell className="text-sm">
                {t ? (t.streamViewType ? "On" : "Off") : missing}
              </TableCell>
              <TableCell>
                <ConfirmDelete
                  what={`table "${name}"`}
                  description={
                    t?.deletionProtection
                      ? "Deletion protection is on, so DynamoDB refuses; turn it off in the table's settings first."
                      : "Its items, indexes and stream are deleted with it."
                  }
                  onConfirm={() => deleteTable.mutateAsync(name)}
                />
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
