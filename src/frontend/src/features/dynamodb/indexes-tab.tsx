import { type Table as DynamoTable, keyLabel } from "@/api/dynamodb/map"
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

/** A table's secondary indexes: each one's key, what it holds, its status; Items reads one. */
export function IndexesTab({
  table,
  onRead,
}: {
  table: DynamoTable
  onRead: (index: string) => void
}) {
  if (table.indexes.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No secondary indexes. Add one with UpdateTable in the generic console, or in the stack.
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <Table aria-label="Indexes">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Kind</TableHead>
            <TableHead>Key</TableHead>
            <TableHead>Holds</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {table.indexes.map((index) => (
            <TableRow key={index.name}>
              <TableCell>
                <Button variant="link" className="h-auto px-0" onClick={() => onRead(index.name)}>
                  {index.name}
                </Button>
              </TableCell>
              <TableCell>{index.kind === "global" ? "Global" : "Local"}</TableCell>
              <TableCell className="font-mono text-xs">{keyLabel(index.keys)}</TableCell>
              <TableCell className="text-sm">
                {index.projection === "ALL"
                  ? "Every attribute"
                  : index.projection === "KEYS_ONLY"
                    ? "Keys only"
                    : `Keys and ${index.included.join(", ")}`}
              </TableCell>
              <TableCell>
                {index.status ? (
                  <Badge variant={index.status === "ACTIVE" ? "secondary" : "outline"}>
                    {index.status}
                  </Badge>
                ) : (
                  "—"
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        On this release, a global index added to a table that already has items starts empty: it
        holds only items written after it was created.
      </p>
    </div>
  )
}
