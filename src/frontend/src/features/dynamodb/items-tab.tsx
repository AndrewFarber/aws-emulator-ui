import { FilterIcon, PlayIcon, PlusIcon, XIcon } from "lucide-react"
import { useState } from "react"

import { itemKey, plainItem } from "@/api/dynamodb/attribute-values"
import { keyNames, type Table } from "@/api/dynamodb/map"
import { useSearch, useTimeToLive } from "@/api/dynamodb/queries"
import {
  buildSearch,
  type Filter,
  type FilterType,
  filterOperators,
  newSearch,
  type Search,
  type SearchInput,
  type SortOperator,
  sortOperators,
} from "@/api/dynamodb/search"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { errorMessage } from "@/lib/format"
import { ItemDialog, type ItemEditing } from "./item-dialog"
import { ItemGrid, itemsLabel } from "./item-grid"

/** The Select's value for reading the table itself rather than an index. */
const tableItself = "(table)"

const filterTypes: { value: FilterType; label: string }[] = [
  { value: "S", label: "String" },
  { value: "N", label: "Number" },
  { value: "BOOL", label: "Boolean" },
]

/**
 * A table's items: a scan, or a query on the table's key or an index's, with
 * filters; 50 at a time, then Load more. Opens on a scan of the table, or a
 * scan of the index the page was opened for.
 */
export function ItemsTab({
  instance,
  table,
  index,
}: {
  instance: string
  table: Table
  index: string | undefined
}) {
  const start: Search = { ...newSearch, ...(index && { index }) }
  const [draft, setDraft] = useState<Search>(start)
  const [sent, setSent] = useState<{ mode: Search["mode"]; input: SearchInput; keys: string[] }>(
    () => ({ mode: "scan", input: index ? { IndexName: index } : {}, keys: keyNames(table.keys) }),
  )
  const [editing, setEditing] = useState<ItemEditing>()
  const ttl = useTimeToLive(instance, table.name)

  const read = draft.index ? table.indexes.find((i) => i.name === draft.index) : undefined
  const keys = read?.keys ?? table.keys
  const built = buildSearch(draft, keys)
  const set = (patch: Partial<Search>) => setDraft((d) => ({ ...d, ...patch }))

  function run(e: React.FormEvent) {
    e.preventDefault()
    if (!built.input) return
    // An index's items show its key first, then the table's.
    const names = [...new Set([...keyNames(keys), ...keyNames(table.keys)])]
    setSent({ mode: draft.mode, input: built.input, keys: names })
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={run} className="flex flex-col gap-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field className="w-32">
            <FieldLabel>Read by</FieldLabel>
            <Select
              value={draft.mode}
              onValueChange={(next) => set({ mode: (next as Search["mode"]) ?? "scan" })}
            >
              <SelectTrigger aria-label="Scan or query" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="scan" label="Scan">
                  Scan
                </SelectItem>
                <SelectItem value="query" label="Query">
                  Query
                </SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field className="w-52">
            <FieldLabel>Table or index</FieldLabel>
            <Select
              value={draft.index ?? tableItself}
              onValueChange={(next) => {
                const name = (next as string | null) ?? tableItself
                set({
                  index: name === tableItself ? undefined : name,
                  sortValue: "",
                  sortValueTo: "",
                })
              }}
            >
              <SelectTrigger aria-label="Table or index" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={tableItself} label={`Table ${table.name}`}>
                  Table {table.name}
                </SelectItem>
                {table.indexes.map((i) => (
                  <SelectItem key={i.name} value={i.name} label={`Index ${i.name}`}>
                    Index {i.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {draft.mode === "query" && (
            <Field className="w-48">
              <FieldLabel htmlFor="partition-value">
                {keys.partition.name} ({keys.partition.type})
              </FieldLabel>
              <Input
                id="partition-value"
                autoComplete="off"
                spellCheck={false}
                placeholder="Equal to"
                value={draft.partitionValue}
                onValueChange={(value) => set({ partitionValue: value })}
              />
            </Field>
          )}
          {draft.mode === "query" && keys.sort && (
            <SortFields keys={keys} draft={draft} set={set} />
          )}
        </div>
        {draft.filters.map((filter, i) => (
          <FilterRow
            // biome-ignore lint/suspicious/noArrayIndexKey: filters have no identity but their place
            key={i}
            n={i + 1}
            filter={filter}
            onChange={(next) => set({ filters: draft.filters.map((f, j) => (j === i ? next : f)) })}
            onRemove={() => set({ filters: draft.filters.filter((_, j) => j !== i) })}
          />
        ))}
        {built.problem && <FieldError>{built.problem}</FieldError>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={built.problem !== undefined}>
            <PlayIcon data-icon="inline-start" />
            Run
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              set({
                filters: [...draft.filters, { attribute: "", operator: "=", type: "S", value: "" }],
              })
            }
          >
            <FilterIcon data-icon="inline-start" />
            Add filter
          </Button>
          {draft.mode === "query" && (
            <span className="flex items-center gap-2 text-sm">
              <Switch
                aria-label="Descending"
                checked={draft.descending}
                onCheckedChange={(descending) => set({ descending })}
              />
              Descending
            </span>
          )}
          {draft.mode === "scan" && (
            <span className="text-xs text-muted-foreground">
              A scan reads every item, then filters; a query reads one partition.
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            className="ml-auto"
            onClick={() => setEditing({ kind: "new" })}
          >
            <PlusIcon data-icon="inline-start" />
            Create item
          </Button>
        </div>
      </form>
      <Results
        instance={instance}
        table={table.name}
        sent={sent}
        ttlAttribute={ttl.data?.attribute}
        // An index result carries the index key too; GetItem takes the table key alone.
        onOpen={(key) => setEditing({ kind: "open", key: itemKey(key, keyNames(table.keys)) })}
      />
      <ItemDialog
        instance={instance}
        table={table}
        editing={editing}
        onClose={() => setEditing(undefined)}
        onEdit={setEditing}
      />
    </div>
  )
}

function SortFields({
  keys,
  draft,
  set,
}: {
  keys: NonNullable<Table["keys"]>
  draft: Search
  set: (patch: Partial<Search>) => void
}) {
  const sort = keys.sort
  if (!sort) return null
  return (
    <>
      <Field className="w-44">
        <FieldLabel>
          {sort.name} ({sort.type})
        </FieldLabel>
        <Select
          value={draft.sortOperator}
          onValueChange={(next) => set({ sortOperator: (next as SortOperator) ?? "=" })}
        >
          <SelectTrigger aria-label="Sort key condition" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sortOperators.map((o) => (
              <SelectItem key={o.value} value={o.value} label={o.label}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Input
        aria-label="Sort key value"
        className="w-40"
        autoComplete="off"
        spellCheck={false}
        placeholder="Any, when empty"
        value={draft.sortValue}
        onValueChange={(value) => set({ sortValue: value })}
      />
      {draft.sortOperator === "between" && (
        <Input
          aria-label="Sort key upper bound"
          className="w-40"
          autoComplete="off"
          spellCheck={false}
          placeholder="And"
          value={draft.sortValueTo}
          onValueChange={(value) => set({ sortValueTo: value })}
        />
      )}
    </>
  )
}

function FilterRow({
  n,
  filter,
  onChange,
  onRemove,
}: {
  n: number
  filter: Filter
  onChange: (next: Filter) => void
  onRemove: () => void
}) {
  const takesValue = filter.operator !== "exists" && filter.operator !== "not_exists"
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-12 text-xs text-muted-foreground">{n === 1 ? "Where" : "and"}</span>
      <Input
        aria-label={`Filter ${n} attribute`}
        className="w-44"
        autoComplete="off"
        spellCheck={false}
        placeholder="Attribute"
        value={filter.attribute}
        onValueChange={(attribute) => onChange({ ...filter, attribute })}
      />
      <Select
        value={filter.operator}
        onValueChange={(next) =>
          onChange({ ...filter, operator: (next as Filter["operator"]) ?? "=" })
        }
      >
        <SelectTrigger aria-label={`Filter ${n} condition`} className="w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {filterOperators.map((o) => (
            <SelectItem key={o.value} value={o.value} label={o.label}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {takesValue && (
        <>
          <Select
            value={filter.type}
            onValueChange={(next) => onChange({ ...filter, type: (next as FilterType) ?? "S" })}
          >
            <SelectTrigger aria-label={`Filter ${n} type`} className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {filterTypes.map((t) => (
                <SelectItem key={t.value} value={t.value} label={t.label}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            aria-label={`Filter ${n} value`}
            className="w-44"
            autoComplete="off"
            spellCheck={false}
            placeholder={filter.type === "BOOL" ? "true or false" : "Value"}
            value={filter.value}
            onValueChange={(value) => onChange({ ...filter, value })}
          />
        </>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove filter ${n}`}
        onClick={onRemove}
      >
        <XIcon />
      </Button>
    </div>
  )
}

function Results({
  instance,
  table,
  sent,
  ttlAttribute,
  onOpen,
}: {
  instance: string
  table: string
  sent: { mode: Search["mode"]; input: SearchInput; keys: string[] }
  ttlAttribute: string | undefined
  onOpen: Parameters<typeof ItemGrid>[0]["onOpen"]
}) {
  const search = useSearch(instance, table, sent.mode, sent.input)
  if (search.isPending) return <Skeleton className="h-40" />
  if (search.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>The {sent.mode} failed</AlertTitle>
        <AlertDescription>{errorMessage(search.error)}</AlertDescription>
      </Alert>
    )
  }
  const pages = search.data.pages
  const items = pages.flatMap((p) => p.items)
  const scanned = pages.reduce((sum, p) => sum + p.scanned, 0)
  const summary =
    scanned > items.length
      ? `${itemsLabel(items.length)} returned of ${scanned} read; filters dropped the rest.`
      : `${itemsLabel(items.length)} returned.`
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span role="status">
          {summary}
          {search.hasNextPage ? " There are more." : ""}
        </span>
        {items.length > 0 && (
          <CopyButton
            text={JSON.stringify(items.map(plainItem), null, 2)}
            what="the items shown, as JSON"
          />
        )}
      </div>
      {items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No items</EmptyTitle>
            <EmptyDescription>
              {sent.input.IndexName
                ? "An index holds only items with its key attributes. On this release, an index added after items were written stays empty until they're written again."
                : "Create one here, or run what writes them."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ItemGrid
          label="Items"
          items={items}
          keyNames={sent.keys}
          ttlAttribute={ttlAttribute}
          onOpen={onOpen}
        />
      )}
      {search.hasNextPage && (
        <Button
          variant="outline"
          className="self-start"
          disabled={search.isFetchingNextPage}
          onClick={() => search.fetchNextPage()}
        >
          {search.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  )
}
