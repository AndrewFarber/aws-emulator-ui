import { SendIcon } from "lucide-react"
import { useState } from "react"
import { usePutRecords } from "@/api/kinesis/queries"
import { partitionKeys, putRecordsLimit, textData } from "@/api/kinesis/records"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * Puts a record, as text, one or more times in one PutRecords: the same
 * partition key (one shard, in order) or one per record (spread over shards).
 */
export function PutRecordsDialog({ where, stream }: { where: RegionParams; stream: string }) {
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState("key-1")
  const [data, setData] = useState('{"hello": "world"}')
  const [times, setTimes] = useState("1")
  const [spread, setSpread] = useState(false)
  const put = usePutRecords(where, stream)
  const n = Number(times)
  const timesOk = Number.isInteger(n) && n >= 1 && n <= putRecordsLimit

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) put.reset()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const encoded = textData(data)
    const records = partitionKeys(key.trim(), n, spread).map((partitionKey) => ({
      data: encoded,
      partitionKey,
    }))
    let result: Awaited<ReturnType<typeof put.mutateAsync>>
    try {
      result = await put.mutateAsync(records)
    } catch {
      return // shown under the form
    }
    if (result.failed > 0) {
      toast.error(`${result.failed} of ${n} records failed`)
      return
    }
    const shards = new Set(result.shards).size
    toast.success(
      n === 1
        ? `Put a record in ${result.shards[0]}`
        : `Put ${n} records in ${shards === 1 ? "1 shard" : `${shards} shards`}`,
    )
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <SendIcon data-icon="inline-start" />
        Put records
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Put records</DialogTitle>
            <DialogDescription>Into {stream}, as its producers would.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="partition-key">Partition key</FieldLabel>
            <Input
              id="partition-key"
              autoComplete="off"
              spellCheck={false}
              required
              value={key}
              onValueChange={(value) => setKey(value)}
            />
            <FieldDescription>Records with one key go to one shard, in order.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="record-data">Data</FieldLabel>
            <Textarea
              id="record-data"
              spellCheck={false}
              className="min-h-28 font-mono text-xs"
              value={data}
              onChange={(e) => setData(e.target.value)}
            />
            <FieldDescription>Sent as its UTF-8 bytes, as a producer sends text.</FieldDescription>
          </Field>
          <div className="flex flex-wrap items-end gap-4">
            <Field className="w-32" data-invalid={timesOk ? undefined : true}>
              <FieldLabel htmlFor="record-times">Times</FieldLabel>
              <Input
                id="record-times"
                type="number"
                min={1}
                max={putRecordsLimit}
                value={times}
                onValueChange={(value) => setTimes(value)}
              />
            </Field>
            <div className="flex items-center gap-3 pb-2 text-sm">
              <Switch
                aria-label="One key per record"
                checked={spread}
                onCheckedChange={setSpread}
              />
              <span>One key per record ({key.trim() || "key"}-1, -2, …), spread over shards</span>
            </div>
          </div>
          {!timesOk && <FieldError>Between 1 and {putRecordsLimit} at a time.</FieldError>}
          {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={key.trim() === "" || !timesOk || put.isPending}>
              {put.isPending ? "Putting…" : "Put"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
