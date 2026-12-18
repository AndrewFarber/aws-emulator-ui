import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateTrail } from "@/api/cloudtrail/queries"
import { useBuckets } from "@/api/s3/queries"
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
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** Creates a trail that delivers its log files to one of the instance's S3 buckets. */
export function CreateTrailDialog({ instance }: { instance: string }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [bucket, setBucket] = useState("")
  const [keyPrefix, setKeyPrefix] = useState("")
  const [multiRegion, setMultiRegion] = useState(false)
  const [allowDelivery, setAllowDelivery] = useState(true)
  const buckets = useBuckets(instance)
  const create = useCreateTrail(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setBucket("")
      setKeyPrefix("")
      setMultiRegion(false)
      setAllowDelivery(true)
      create.reset()
    }
  }

  const trimmedName = name.trim()
  const ready = trimmedName !== "" && bucket !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({ name: trimmedName, bucket, keyPrefix, multiRegion, allowDelivery })
    } catch {
      return // shown under the form
    }
    toast.success(`Created trail ${trimmedName}; start its logging to deliver log files`)
    onOpenChange(false)
  }

  const bucketList = buckets.data ?? []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create trail
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create a trail</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="trail-name">Name</FieldLabel>
            <Input
              id="trail-name"
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="my-trail"
              value={name}
              onValueChange={(value) => setName(value)}
            />
            <FieldDescription>
              3 to 128 letters, digits, periods, underscores and hyphens.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>S3 bucket</FieldLabel>
            <Select value={bucket} onValueChange={(next) => setBucket(next ?? "")}>
              <SelectTrigger
                aria-label="S3 bucket"
                className="w-full"
                disabled={bucketList.length === 0}
              >
                <SelectValue
                  placeholder={buckets.isPending ? "Loading buckets…" : "Pick a bucket"}
                />
              </SelectTrigger>
              <SelectContent>
                {bucketList.map((b) => (
                  <SelectItem key={b.name} value={b.name} label={b.name}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {buckets.isSuccess && bucketList.length === 0 && (
              <FieldDescription>
                No buckets in {instance}; create one on the S3 page.
              </FieldDescription>
            )}
            {buckets.isError && <FieldError>{errorMessage(buckets.error)}</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="trail-key-prefix">Key prefix (optional)</FieldLabel>
            <Input
              id="trail-key-prefix"
              autoComplete="off"
              spellCheck={false}
              placeholder="audit"
              value={keyPrefix}
              onValueChange={(value) => setKeyPrefix(value)}
            />
            <FieldDescription>Log files go under [prefix/]AWSLogs/ in the bucket.</FieldDescription>
          </Field>
          <div className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="Multi-region trail"
              checked={multiRegion}
              onCheckedChange={setMultiRegion}
            />
            <span>Multi-region: record events from every region, not just this one</span>
          </div>
          <div className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="Let CloudTrail write to the bucket"
              checked={allowDelivery}
              onCheckedChange={setAllowDelivery}
            />
            <span>
              Let CloudTrail write to the bucket: adds statements to the bucket&apos;s policy.
              Without them, CloudTrail refuses to create the trail.
            </span>
          </div>
          {create.error && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
