import { useNavigate } from "@tanstack/react-router"
import { PencilIcon } from "lucide-react"
import { useState } from "react"

import type { TrailDetails } from "@/api/cloudtrail/client"
import { trailLogsFolder } from "@/api/cloudtrail/map"
import { useUpdateTrail } from "@/api/cloudtrail/queries"
import { useKmsKeys } from "@/api/kms/queries"
import { useBuckets } from "@/api/s3/queries"
import { useTopics } from "@/api/sns/queries"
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
import { yesNo } from "./labels"
import {
  changesSomething,
  type GeneralSettings,
  generalSettingsOf,
  generalUpdate,
} from "./trail-form"

/** A picker's value for "none" (no SNS topic, no KMS key). */
const none = "none"

/** Where the trail delivers, and how: storage, regions, validation, SNS and KMS. */
export function TrailGeneral({ instance, trail }: { instance: string; trail: TrailDetails }) {
  const navigate = useNavigate()

  const rows: { label: string; value: React.ReactNode }[] = [
    { label: "ARN", value: <span className="font-mono text-xs">{trail.arn}</span> },
    { label: "Home region", value: trail.homeRegion ?? "—" },
    {
      label: "S3 bucket",
      value: (
        <Button
          variant="link"
          className="h-auto px-0 font-mono text-xs"
          onClick={() =>
            navigate({
              to: "/s3/$bucket",
              params: { bucket: trail.bucket },
              search: { prefix: trailLogsFolder(trail.keyPrefix) },
            })
          }
        >
          {trail.bucket}
        </Button>
      ),
    },
    { label: "Key prefix", value: trail.keyPrefix ?? "—" },
    { label: "Multi-region", value: yesNo(trail.multiRegion) },
    { label: "Global service events", value: yesNo(trail.globalServiceEvents) },
    { label: "Log file validation", value: trail.logFileValidation ? "On" : "Off" },
    {
      label: "SNS topic",
      value: trail.snsTopicName ? (
        <Button
          variant="link"
          className="h-auto px-0"
          onClick={() =>
            navigate({ to: "/sns/topics/$topic", params: { topic: trail.snsTopicName ?? "" } })
          }
        >
          {trail.snsTopicName}
        </Button>
      ) : (
        "None"
      ),
    },
    {
      label: "KMS key",
      value: trail.kmsKeyId ? (
        <span className="font-mono text-xs">{trail.kmsKeyId}</span>
      ) : (
        "None (SSE-S3)"
      ),
    },
    { label: "Organization trail", value: yesNo(trail.organization) },
  ]

  return (
    <section aria-labelledby="general-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="general-title" className="font-heading font-medium">
          General
        </h2>
        <EditGeneralDialog instance={instance} trail={trail} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Changes the trail's general settings through UpdateTrail, sending only what changed. */
function EditGeneralDialog({ instance, trail }: { instance: string; trail: TrailDetails }) {
  const [open, setOpen] = useState(false)
  const before = generalSettingsOf(trail)
  const [settings, setSettings] = useState<GeneralSettings>(before)
  const [allowDelivery, setAllowDelivery] = useState(true)
  const buckets = useBuckets(instance)
  const topics = useTopics(instance)
  const keys = useKmsKeys(instance)
  const update = useUpdateTrail(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setSettings(generalSettingsOf(trail))
      setAllowDelivery(true)
      update.reset()
    }
  }

  const change = (part: Partial<GeneralSettings>) => setSettings({ ...settings, ...part })
  const input = generalUpdate(trail.name, before, settings)
  const storageChanged = input.S3BucketName !== undefined || input.S3KeyPrefix !== undefined

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const delivery =
      storageChanged && allowDelivery
        ? { bucket: settings.bucket, keyPrefix: settings.keyPrefix.trim() }
        : undefined
    try {
      await update.mutateAsync({ input, allowDelivery: delivery })
    } catch {
      return // shown under the form
    }
    toast.success(`Saved trail ${trail.name}`)
    setOpen(false)
  }

  const bucketNames = (buckets.data ?? []).map((b) => b.name)
  const topicNames = (topics.data ?? []).map((t) => t.name)
  const keyArns = (keys.data ?? []).filter((k) => !k.awsManaged).map((k) => k.arn)
  // The trail's own values stay pickable even when the lists don't hold them.
  const withCurrent = (values: string[], current: string) =>
    current && !values.includes(current) ? [current, ...values] : values

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PencilIcon data-icon="inline-start" />
        Edit general
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit trail {trail.name}</DialogTitle>
            <DialogDescription>Its name can't change.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>S3 bucket</FieldLabel>
            <Select
              value={settings.bucket}
              onValueChange={(next) => change({ bucket: next ?? "" })}
            >
              <SelectTrigger aria-label="S3 bucket" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {withCurrent(bucketNames, before.bucket).map((name) => (
                  <SelectItem key={name} value={name} label={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-key-prefix">Key prefix (optional)</FieldLabel>
            <Input
              id="edit-key-prefix"
              autoComplete="off"
              spellCheck={false}
              value={settings.keyPrefix}
              onValueChange={(value) => change({ keyPrefix: value })}
            />
          </Field>
          {storageChanged && (
            <div className="flex items-start gap-3 text-sm">
              <Switch
                aria-label="Let CloudTrail write to the bucket"
                checked={allowDelivery}
                onCheckedChange={setAllowDelivery}
              />
              <span>
                Let CloudTrail write to the new location: adds statements to the bucket&apos;s
                policy first.
              </span>
            </div>
          )}
          <div className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="Multi-region trail"
              checked={settings.multiRegion}
              onCheckedChange={(on) => change({ multiRegion: on })}
            />
            <span>Multi-region: record events from every region</span>
          </div>
          <div className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="Global service events"
              checked={settings.globalServiceEvents}
              onCheckedChange={(on) => change({ globalServiceEvents: on })}
            />
            <span>Global service events: include IAM's and STS's, which have no region</span>
          </div>
          <div className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="Log file validation"
              checked={settings.logFileValidation}
              onCheckedChange={(on) => change({ logFileValidation: on })}
            />
            <span>Log file validation: an hourly digest file shows whether a log file changed</span>
          </div>
          <Field>
            <FieldLabel>SNS notification</FieldLabel>
            <Select
              value={settings.snsTopicName || none}
              onValueChange={(next) => change({ snsTopicName: next && next !== none ? next : "" })}
            >
              <SelectTrigger aria-label="SNS topic" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={none} label="No notification">
                  No notification
                </SelectItem>
                {withCurrent(topicNames, before.snsTopicName).map((name) => (
                  <SelectItem key={name} value={name} label={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>KMS key</FieldLabel>
            <Select
              value={settings.kmsKeyId || none}
              onValueChange={(next) => change({ kmsKeyId: next && next !== none ? next : "" })}
            >
              <SelectTrigger aria-label="KMS key" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={none} label="None (SSE-S3)">
                  None (SSE-S3)
                </SelectItem>
                {withCurrent(keyArns, before.kmsKeyId).map((arn) => (
                  <SelectItem key={arn} value={arn} label={arn}>
                    <span className="font-mono text-xs">{arn}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>
              Encrypts log files with SSE-KMS; the key's policy must let CloudTrail use it.
            </FieldDescription>
          </Field>
          {update.error && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!changesSomething(input) || update.isPending}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
