import { LinkIcon } from "lucide-react"
import { useState } from "react"
import { type ObjectRef, s3 } from "@/api/s3/client"
import type { RegionParams } from "@/api/types"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"

/** How long a presigned URL works: AWS's console offers 1 minute to 12 hours. */
const expiries = [
  { label: "15 minutes", seconds: 15 * 60 },
  { label: "1 hour", seconds: 60 * 60 },
  { label: "12 hours", seconds: 12 * 60 * 60 },
  { label: "7 days", seconds: 7 * 24 * 60 * 60 },
]

/** Makes a presigned GET URL for the object, for curl or a browser, and copies it. */
export function PresignDialog({ where, object }: { where: RegionParams; object: ObjectRef }) {
  const [open, setOpen] = useState(false)
  const [expiry, setExpiry] = useState(String(expiries[1].seconds))
  const [url, setUrl] = useState<string>()
  const [error, setError] = useState<unknown>()

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setUrl(undefined)
      setError(undefined)
    }
  }

  async function make() {
    setError(undefined)
    try {
      setUrl(await s3.presign(where, object, Number(expiry)))
    } catch (err) {
      setError(err)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <LinkIcon data-icon="inline-start" />
        Presigned URL
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Presigned URL for {object.key}</DialogTitle>
          <DialogDescription>
            Anyone with the URL can download the object from {whereText(where)} until it expires.
            The instance's certificate is its own: give curl <code>--cacert</code> or{" "}
            <code>-k</code>.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel>Expires after</FieldLabel>
          <div className="flex gap-2">
            <Select
              value={expiry}
              onValueChange={(next) => {
                setExpiry(next ?? expiry)
                setUrl(undefined)
              }}
            >
              <SelectTrigger aria-label="Expires after" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {expiries.map((e) => (
                  <SelectItem key={e.seconds} value={String(e.seconds)} label={e.label}>
                    {e.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={make}>Make URL</Button>
          </div>
          {error !== undefined && <FieldError>{errorMessage(error)}</FieldError>}
        </Field>
        {url && (
          <div className="flex items-start gap-2">
            <Textarea
              aria-label="Presigned URL"
              readOnly
              className="min-h-24 font-mono text-xs break-all"
              value={url}
            />
            <CopyButton text={url} what="presigned URL" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
