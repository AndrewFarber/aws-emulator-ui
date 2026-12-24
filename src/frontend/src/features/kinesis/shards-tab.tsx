import { useState } from "react"
import type { Stream } from "@/api/kinesis/map"
import { useShards, useUpdateShardCount } from "@/api/kinesis/queries"
import { hashShare, shardOpen } from "@/api/kinesis/records"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * A stream's shards, open and closed: each one's share of the hash key space
 * and its parents after a reshard; a provisioned stream's shard count changes here.
 */
export function ShardsTab({ where, stream }: { where: RegionParams; stream: Stream }) {
  const shards = useShards(where, stream.name)
  if (shards.isPending) return <Skeleton className="h-24" />
  if (shards.isError) {
    return <CallFailed error={shards.error}>Couldn&apos;t list shards</CallFailed>
  }
  const open = shards.data.filter(shardOpen).length
  return (
    <div className="flex flex-col gap-4">
      {!stream.onDemand && <ShardCountForm where={where} stream={stream.name} open={open} />}
      <Table aria-label="Shards">
        <TableHeader>
          <TableRow>
            <TableHead>Shard</TableHead>
            <TableHead>State</TableHead>
            <TableHead className="text-right">Hash keys</TableHead>
            <TableHead>Parents</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shards.data.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="font-mono text-xs">{s.id}</TableCell>
              <TableCell>
                <Badge variant={shardOpen(s) ? "secondary" : "outline"}>
                  {shardOpen(s) ? "Open" : "Closed"}
                </Badge>
              </TableCell>
              <TableCell className="text-right text-sm tabular-nums">{hashShare(s)}</TableCell>
              <TableCell className="font-mono text-xs">
                {[s.parent, s.adjacentParent].filter(Boolean).join(", ") || "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        A closed shard takes no new records; its records stay readable until they expire, then its
        children carry on.
      </p>
    </div>
  )
}

function ShardCountForm({
  where,
  stream,
  open,
}: {
  where: RegionParams
  stream: string
  open: number
}) {
  const [target, setTarget] = useState(String(open))
  const update = useUpdateShardCount(where, stream)
  const n = Number(target)
  const ok = Number.isInteger(n) && n >= 1 && n !== open

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await update.mutateAsync(n)
    } catch {
      return // shown under the form
    }
    toast.success(`Resharding ${stream} to ${n} shards`)
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <Field className="w-40">
        <FieldLabel htmlFor="shard-count">Open shards</FieldLabel>
        <Input
          id="shard-count"
          type="number"
          min={1}
          value={target}
          onValueChange={(value) => setTarget(value)}
        />
        <FieldDescription>Split or merged evenly.</FieldDescription>
      </Field>
      <Button type="submit" variant="outline" disabled={!ok || update.isPending}>
        Update shard count
      </Button>
      {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
    </form>
  )
}
