import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { CalculatorIcon, EraserIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"

import { billingLabel, keyLabel, keyNames, type Table } from "@/api/dynamodb/map"
import { useDeleteMatching, useDeleteTable, useItemCount, useTable } from "@/api/dynamodb/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { IndexesTab } from "./indexes-tab"
import { itemsLabel } from "./item-grid"
import { ItemsTab } from "./items-tab"
import { SettingsTab } from "./settings-tab"
import { defaultTableTab, isTableTab, type TableTab, tableTabs } from "./table-tabs"
import { TagsTab } from "./tags-tab"

/** One table: its key and status above tabs for its items, indexes, settings and tags. */
export function TablePage() {
  const instance = useHealthyInstance()
  const { table } = useParams({ from: "/dynamodb/tables/$table" })
  const search = useSearch({ from: "/dynamodb/tables/$table" })
  const tab = search.tab ?? defaultTableTab
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/dynamodb/tables" })
  // The tab goes in the URL, so a reload or a link keeps it; Items, the default, stays out.
  const show = (next: TableTab, index?: string) =>
    navigate({
      to: "/dynamodb/tables/$table",
      params: { table },
      search: { ...(next !== defaultTableTab && { tab: next }), ...(index && { index }) },
      replace: true,
    })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="table-title">
      <PageBreadcrumb
        crumbs={[{ label: "DynamoDB" }, { label: "Tables", onOpen: openList }, { label: table }]}
      />
      {instance ? (
        <TableView
          instance={instance}
          name={table}
          tab={tab}
          index={search.index}
          onShow={show}
          onDeleted={openList}
        />
      ) : (
        <h1 id="table-title" className="font-heading text-lg font-medium">
          {table}
        </h1>
      )}
    </section>
  )
}

function TableView({
  instance,
  name,
  tab,
  index,
  onShow,
  onDeleted,
}: {
  instance: string
  name: string
  tab: TableTab
  index: string | undefined
  onShow: (tab: TableTab, index?: string) => void
  onDeleted: () => void
}) {
  const described = useTable(instance, name)
  if (described.isPending) return <Skeleton className="h-32" />
  if (described.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t open table {name}</AlertTitle>
        <AlertDescription>{errorMessage(described.error)}</AlertDescription>
      </Alert>
    )
  }
  const table = described.data
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="table-title" className="font-heading text-lg font-medium">
              {name}
            </h1>
            <Badge variant={table.status === "ACTIVE" ? "secondary" : "outline"}>
              {table.status}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Key <span className="font-mono text-xs">{keyLabel(table.keys)}</span> ·{" "}
            {billingLabel(table.billingMode)} · {table.indexes.length} indexes · stream{" "}
            {table.streamViewType ? "on" : "off"}
          </p>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{table.arn}</p>
            <CopyButton text={table.arn} what="table ARN" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <CountButton instance={instance} table={table} />
          <EmptyTableButton instance={instance} table={table} />
          <DeleteTableButton instance={instance} table={table} onDeleted={onDeleted} />
        </div>
      </div>
      <Tabs value={tab} onValueChange={(next) => isTableTab(next) && onShow(next)}>
        <TabsList aria-label="Table tabs">
          {tableTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="items" className="pt-3">
          {/* Keyed by the index, so opening the page for an index starts its search over. */}
          <ItemsTab key={index ?? ""} instance={instance} table={table} index={index} />
        </TabsContent>
        <TabsContent value="indexes" className="pt-3">
          <IndexesTab table={table} onRead={(i) => onShow("items", i)} />
        </TabsContent>
        <TabsContent value="settings" className="pt-3">
          <SettingsTab instance={instance} table={table} />
        </TabsContent>
        <TabsContent value="tags" className="pt-3">
          <TagsTab instance={instance} table={name} arn={table.arn} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** The item count, by a scan when asked: DescribeTable's lags (AWS: 6 hours; this release: never). */
function CountButton({ instance, table }: { instance: string; table: Table }) {
  const [asked, setAsked] = useState(false)
  const count = useItemCount(instance, table.name, asked)
  const label = !asked
    ? "Count items"
    : count.isFetching
      ? "Counting…"
      : count.isError
        ? "Couldn't count"
        : itemsLabel(count.data ?? 0)
  return (
    <Button
      variant="outline"
      title="Counts by a scan of the whole table"
      disabled={count.isFetching}
      onClick={() => (asked ? count.refetch() : setAsked(true))}
    >
      <CalculatorIcon data-icon="inline-start" />
      {label}
    </Button>
  )
}

/** Deletes every item and keeps the table, its indexes and settings: a reset between test runs. */
function EmptyTableButton({ instance, table }: { instance: string; table: Table }) {
  const empty = useDeleteMatching(instance, table.name)
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Delete every item in ${table.name}?`}
      description="The table stays, with its indexes, stream and settings. Each deletion goes to the stream."
      confirmLabel="Delete items"
      agentConfirm={`Deletes every item in table ${table.name}`}
      done={`Emptied ${table.name}`}
      failed={`Couldn't empty ${table.name}`}
      onConfirm={async () => {
        const n = await empty.mutateAsync({ keyNames: keyNames(table.keys) })
        toast.success(`${itemsLabel(n)} deleted`)
      }}
    >
      <EraserIcon data-icon="inline-start" />
      Delete all items
    </ConfirmButton>
  )
}

function DeleteTableButton({
  instance,
  table,
  onDeleted,
}: {
  instance: string
  table: Table
  onDeleted: () => void
}) {
  const remove = useDeleteTable(instance)
  return (
    <ConfirmButton
      trigger={<Button variant="destructive" />}
      title={`Delete table ${table.name}?`}
      description={
        table.deletionProtection
          ? "Deletion protection is on, so DynamoDB refuses; turn it off in Settings first."
          : "Its items, indexes and stream are deleted with it."
      }
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes table ${table.name} and its items`}
      done={`Deleted table ${table.name}`}
      failed={`Couldn't delete table ${table.name}`}
      onConfirm={async () => {
        await remove.mutateAsync(table.name)
        onDeleted()
      }}
    >
      <Trash2Icon data-icon="inline-start" />
      Delete table
    </ConfirmButton>
  )
}
