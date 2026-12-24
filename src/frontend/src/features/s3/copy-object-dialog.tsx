import { useState } from "react"
import { keyProblem } from "@/api/s3/objects"
import { useBuckets, useCopyObject } from "@/api/s3/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** Copy and move pick a bucket and a key; rename picks a key in the same bucket. */
export type CopyMode = "copy" | "move" | "rename"

const titles: Record<CopyMode, string> = { copy: "Copy", move: "Move", rename: "Rename" }
const busy: Record<CopyMode, string> = { copy: "Copying…", move: "Moving…", rename: "Renaming…" }
const done: Record<CopyMode, string> = { copy: "Copied", move: "Moved", rename: "Renamed" }

/**
 * Copies, moves or renames one object. Its metadata and tags go with it; move
 * and rename then delete the source, as S3 has no rename for these buckets.
 */
export function CopyObjectDialog(props: {
  where: RegionParams
  bucket: string
  objectKey: string
  mode: CopyMode
  /** After a move or rename, the panel follows the object to its new key. */
  onDone: (to: { bucket: string; key: string }) => void
}) {
  const { where, bucket, objectKey, mode } = props
  const [open, setOpen] = useState(false)
  const [toBucket, setToBucket] = useState(bucket)
  const [toKey, setToKey] = useState(objectKey)
  const buckets = useBuckets(where)
  const copy = useCopyObject(where)
  const problem =
    keyProblem(toKey) ??
    (toBucket === bucket && toKey === objectKey ? "Choose another key or bucket." : undefined)
  const title = titles[mode]

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setToBucket(bucket)
      setToKey(objectKey)
      copy.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const to = { bucket: toBucket, key: toKey }
    try {
      await copy.mutateAsync({ from: { bucket, key: objectKey }, to, move: mode !== "copy" })
    } catch {
      return // shown below
    }
    toast.success(`${done[mode]} to s3://${to.bucket}/${to.key}`)
    onOpenChange(false)
    props.onDone(to)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>{title}</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {title} {objectKey}
            </DialogTitle>
            <DialogDescription>
              {mode === "copy"
                ? "The copy keeps the object's metadata and tags."
                : "Copies it with its metadata and tags, then deletes the original."}
            </DialogDescription>
          </DialogHeader>
          {mode !== "rename" && (
            <Field>
              <FieldLabel>Bucket</FieldLabel>
              <Select value={toBucket} onValueChange={(next) => setToBucket(next ?? toBucket)}>
                <SelectTrigger aria-label="Destination bucket" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(buckets.data ?? [{ name: bucket }]).map((b) => (
                    <SelectItem key={b.name} value={b.name} label={b.name}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field data-invalid={copy.isError || undefined}>
            <FieldLabel htmlFor="destination-key">Key</FieldLabel>
            <Input
              id="destination-key"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={toKey}
              onValueChange={(value) => setToKey(value)}
            />
            <FieldDescription>The whole key, with its folders: logs/2026/a.json</FieldDescription>
            {copy.isError && <FieldError>{errorMessage(copy.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || copy.isPending}>
              {copy.isPending ? busy[mode] : title}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
