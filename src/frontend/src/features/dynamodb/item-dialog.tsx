import { CopyIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"
import { hasCode } from "@/api/client"
import {
  type Item,
  type ItemFormat,
  itemJson,
  itemPlainSafe,
  parseItem,
} from "@/api/dynamodb/attribute-values"
import { keyNames, type Table } from "@/api/dynamodb/map"
import { useDeleteItem, useItem, usePutItem } from "@/api/dynamodb/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { keyProblem, newItem, saveKind } from "./item-editing"

/** What the item editor shows: a new item (maybe a copy), or one item by its key. */
export type ItemEditing = { kind: "new"; from?: Item } | { kind: "open"; key: Item }

/**
 * An item's editor, as JSON: plain JSON when it holds the item exactly, or
 * DynamoDB JSON, with each value's type (sets, blobs, exact numbers).
 */
export function ItemDialog({
  where,
  table,
  editing,
  onClose,
  onEdit,
}: {
  where: RegionParams
  table: Table
  editing: ItemEditing | undefined
  onClose: () => void
  /** Opens another item in the editor: Duplicate's copy of the opened item. */
  onEdit: (next: ItemEditing) => void
}) {
  return (
    <Dialog open={editing !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {editing?.kind === "new" && (
          <ItemForm
            key={JSON.stringify(editing.from ?? null)}
            where={where}
            table={table}
            item={editing.from ?? newItem(table.keys)}
            onSaved={onClose}
            onEdit={onEdit}
          />
        )}
        {editing?.kind === "open" && (
          <OpenedItem
            where={where}
            table={table}
            itemKey={editing.key}
            onClose={onClose}
            onEdit={onEdit}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** One item, read whole by its key (a search on an index may hold only part of it). */
function OpenedItem({
  where,
  table,
  itemKey,
  onClose,
  onEdit,
}: {
  where: RegionParams
  table: Table
  itemKey: Item
  onClose: () => void
  onEdit: (next: ItemEditing) => void
}) {
  const item = useItem(where, table.name, itemKey)
  if (item.isPending) return <Skeleton className="h-64" />
  if (item.isError || item.data === null) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read the item</AlertTitle>
        <AlertDescription>
          {item.isError ? errorMessage(item.error) : "There's no item with this key any more."}
        </AlertDescription>
      </Alert>
    )
  }
  return (
    <ItemForm
      key={JSON.stringify(item.data)}
      where={where}
      table={table}
      item={item.data}
      opened={item.data}
      onSaved={onClose}
      onEdit={onEdit}
    />
  )
}

function ItemForm({
  where,
  table,
  item,
  opened,
  onSaved,
  onEdit,
}: {
  where: RegionParams
  table: Table
  /** What the editor starts with. */
  item: Item
  /** The saved item it was opened from; none for a new item. */
  opened?: Item
  onSaved: () => void
  onEdit: (next: ItemEditing) => void
}) {
  const [format, setFormat] = useState<ItemFormat>(itemPlainSafe(item) ? "plain" : "dynamodb")
  const [text, setText] = useState(() => itemJson(item, format))
  const [formatProblem, setFormatProblem] = useState<string>()
  const put = usePutItem(where, table.name)
  const remove = useDeleteItem(where, table.name)

  const parsed = parseItem(text, format)
  const problem = parsed.problem ?? (parsed.item && keyProblem(parsed.item, table.keys))
  const kind = parsed.item ? saveKind(parsed.item, opened, table.keys) : undefined

  // Switching reads what's there in one format and writes it in the other.
  function switchFormat(dynamodb: boolean) {
    const next: ItemFormat = dynamodb ? "dynamodb" : "plain"
    if (!parsed.item) {
      setFormatProblem("Fix the JSON first: switching reads it.")
      return
    }
    if (next === "plain" && !itemPlainSafe(parsed.item)) {
      setFormatProblem(
        "Plain JSON can't hold this item exactly: it has a set, binary, or a number like 1.10.",
      )
      return
    }
    setFormatProblem(undefined)
    setFormat(next)
    setText(itemJson(parsed.item, next))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!parsed.item || !kind) return
    const onlyNew = kind === "replace" ? undefined : { partitionKey: table.keys.partition.name }
    try {
      await put.mutateAsync({ item: parsed.item, onlyNew })
    } catch {
      return // shown under the form
    }
    toast.success(
      kind === "replace"
        ? "Saved the item"
        : kind === "copy"
          ? "Saved a new item; the one it was copied from stays"
          : "Created the item",
    )
    onSaved()
  }

  const title = opened ? "Item" : "Create item"
  return (
    <form onSubmit={save} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          In {table.name}. Its key is {keyNames(table.keys).join(" and ")}.
        </DialogDescription>
      </DialogHeader>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="DynamoDB JSON"
          checked={format === "dynamodb"}
          onCheckedChange={switchFormat}
        />
        <span>DynamoDB JSON: every value with its type, as {'{"S": "text"}'}.</span>
      </div>
      {formatProblem && <FieldError>{formatProblem}</FieldError>}
      <Field data-invalid={problem || put.isError ? true : undefined}>
        <FieldLabel htmlFor="item-json">Attributes</FieldLabel>
        <Textarea
          id="item-json"
          spellCheck={false}
          className="min-h-72 font-mono text-xs"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {format === "plain" && (
          <FieldDescription>
            Text is a string, a number a number, an array a list, an object a map. For sets and
            binary, switch to DynamoDB JSON.
          </FieldDescription>
        )}
        {problem && <FieldError>{problem}</FieldError>}
        {kind === "copy" && !problem && (
          <FieldDescription>
            The key changed: saving makes a new item, and the one you opened stays.
          </FieldDescription>
        )}
        {put.isError && (
          <FieldError>
            {hasCode(put.error, "ConditionalCheckFailedException")
              ? "An item with this key exists already: change the key, or open that item."
              : errorMessage(put.error)}
          </FieldError>
        )}
      </Field>
      <DialogFooter className="flex-wrap gap-2 sm:justify-between">
        <div className="flex gap-2">
          {opened && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => onEdit({ kind: "new", from: opened })}
              >
                <CopyIcon data-icon="inline-start" />
                Duplicate
              </Button>
              <ConfirmButton
                trigger={<Button type="button" variant="outline" />}
                title="Delete this item?"
                description="It's deleted from the table and its indexes."
                confirmLabel="Delete"
                agentConfirm={`Permanently deletes an item from table ${table.name}`}
                done="Deleted the item"
                failed="Couldn't delete the item"
                onConfirm={async () => {
                  const key = Object.fromEntries(
                    keyNames(table.keys).map((name) => [name, opened[name]]),
                  ) as Item
                  await remove.mutateAsync(key)
                  onSaved()
                }}
              >
                <Trash2Icon data-icon="inline-start" />
                Delete
              </ConfirmButton>
            </>
          )}
        </div>
        <Button type="submit" disabled={problem !== undefined || put.isPending}>
          {put.isPending ? "Saving…" : kind === "copy" ? "Save as a new item" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  )
}
