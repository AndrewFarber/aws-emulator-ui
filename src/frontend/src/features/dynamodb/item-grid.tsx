import {
  attributeType,
  cellText,
  expired,
  type Item,
  itemColumns,
  itemKey,
  keyId,
} from "@/api/dynamodb/attribute-values"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

/**
 * Items as a table: the key's columns first, then every attribute any item
 * has; an empty cell is an attribute the item lacks. Without key names (a
 * PartiQL result), the columns are only the attributes, by name.
 */
export function ItemGrid({
  items,
  keyNames,
  ttlAttribute,
  onOpen,
  label,
}: {
  items: Item[]
  keyNames: string[]
  /** The table's TTL attribute, to mark items whose time has passed. */
  ttlAttribute?: string
  /** Opens an item, by its key; leave out for items that can't be opened. */
  onOpen?: (key: Item) => void
  label: string
}) {
  const columns = itemColumns(items, keyNames)
  const now = Date.now() / 1000
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column} className={keyNames.includes(column) ? "font-semibold" : ""}>
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item, row) => {
            const key = itemKey(item, keyNames)
            const id = keyNames.length > 0 ? keyId(key) : String(row)
            return (
              <TableRow key={id}>
                {columns.map((column, i) => {
                  const value = item[column]
                  const text = value ? cellText(value) : ""
                  const type = value ? attributeType(value) : undefined
                  return (
                    <TableCell
                      key={column}
                      title={type}
                      className="max-w-xs truncate font-mono text-xs"
                    >
                      {i === 0 && onOpen ? (
                        <span className="flex items-center gap-2">
                          <Button
                            variant="link"
                            size="xs"
                            className="h-auto px-0 font-mono"
                            aria-label={`Open item ${text}`}
                            onClick={() => onOpen(key)}
                          >
                            {text === "" ? "(empty)" : text}
                          </Button>
                          {expired(item, ttlAttribute, now) && (
                            <Badge
                              variant="outline"
                              title="Its time to live has passed. DynamoDB deletes such items within a few days; this release never does."
                            >
                              Expired
                            </Badge>
                          )}
                        </span>
                      ) : (
                        text
                      )}
                    </TableCell>
                  )
                })}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

/** A count of items: "1 item", "2 items". */
export function itemsLabel(n: number): string {
  return n === 1 ? "1 item" : `${n} items`
}
