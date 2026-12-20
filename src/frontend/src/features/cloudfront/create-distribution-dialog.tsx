import { PlusIcon } from "lucide-react"
import { useState } from "react"

import {
  type DistributionCaching,
  type DistributionViewerProtocolPolicy,
  distributionCachePolicies,
  distributionViewerProtocolPolicies,
  type NewDistributionOrigin,
} from "@/api/cloudfront/client"
import { useCreateDistribution } from "@/api/cloudfront/queries"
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

/** Where the distribution fetches from. */
type OriginType = NewDistributionOrigin["type"]

const originTypeLabels: Record<OriginType, string> = {
  s3: "S3 bucket",
  custom: "Custom domain",
}

const viewerProtocolLabels: Record<DistributionViewerProtocolPolicy, string> = {
  "redirect-to-https": "Redirect HTTP to HTTPS",
  "https-only": "HTTPS only",
  "allow-all": "HTTP and HTTPS",
}

const cachingLabels: Record<DistributionCaching, string> = {
  optimized: `Caching on (${distributionCachePolicies.optimized})`,
  disabled: `Caching off (${distributionCachePolicies.disabled})`,
}

const defaultRootObjectDefault = "index.html"

/**
 * Creates an enabled distribution with one origin, an S3 bucket or a custom
 * domain, and a default cache behavior using a managed cache policy.
 */
export function CreateDistributionDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (distribution: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [originType, setOriginType] = useState<OriginType>("s3")
  const [bucket, setBucket] = useState("")
  const [allowRead, setAllowRead] = useState(true)
  const [customDomain, setCustomDomain] = useState("")
  const [defaultRootObject, setDefaultRootObject] = useState(defaultRootObjectDefault)
  const [viewerProtocol, setViewerProtocol] =
    useState<DistributionViewerProtocolPolicy>("redirect-to-https")
  const [caching, setCaching] = useState<DistributionCaching>("optimized")
  const [comment, setComment] = useState("")
  const buckets = useBuckets(instance)
  const create = useCreateDistribution(instance)

  function onOpenChange(next: boolean) {
    if (!next && create.isPending) return
    setOpen(next)
    if (!next) {
      setOriginType("s3")
      setBucket("")
      setAllowRead(true)
      setCustomDomain("")
      setDefaultRootObject(defaultRootObjectDefault)
      setViewerProtocol("redirect-to-https")
      setCaching("optimized")
      setComment("")
      create.reset()
    }
  }

  const origin: NewDistributionOrigin =
    originType === "s3"
      ? { type: "s3", bucket, allowRead }
      : { type: "custom", domainName: customDomain.trim() }
  const ready = originType === "s3" ? bucket !== "" : customDomain.trim() !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let created: Awaited<ReturnType<typeof create.mutateAsync>>
    try {
      created = await create.mutateAsync({
        origin,
        defaultRootObject,
        viewerProtocolPolicy: viewerProtocol,
        caching,
        comment,
      })
    } catch {
      return // shown under the form
    }
    if (created.policyError) {
      toast.error(`Created distribution ${created.id}, but couldn't change the bucket policy`, {
        description: created.policyError,
      })
    } else {
      toast.success(`Created distribution ${created.id}`)
    }
    onOpenChange(false)
    onCreated(created.id)
  }

  const bucketList = buckets.data ?? []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create distribution
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create a distribution</DialogTitle>
            <DialogDescription>
              In {instance} only; nothing reaches real AWS. It starts enabled, with one origin.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Origin type</FieldLabel>
            <Select
              value={originType}
              onValueChange={(next) => setOriginType(next === "custom" ? "custom" : "s3")}
            >
              <SelectTrigger aria-label="Origin type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(originTypeLabels) as OriginType[]).map((type) => (
                  <SelectItem key={type} value={type} label={originTypeLabels[type]}>
                    {originTypeLabels[type]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {originType === "s3" ? (
            <>
              <Field>
                <FieldLabel>Origin bucket</FieldLabel>
                <Select value={bucket} onValueChange={(next) => setBucket(next ?? "")}>
                  <SelectTrigger
                    aria-label="Origin bucket"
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
                <FieldDescription>
                  The distribution signs its requests with an origin access control, made for the
                  bucket if it has none.
                </FieldDescription>
              </Field>
              <div className="flex items-start gap-3 text-sm">
                <Switch
                  aria-label="Let the distribution read the bucket"
                  checked={allowRead}
                  onCheckedChange={setAllowRead}
                />
                <span>
                  Let the distribution read the bucket: adds a statement to the bucket&apos;s
                  policy. Without it, viewers get 403 Access Denied.
                </span>
              </div>
            </>
          ) : (
            <Field>
              <FieldLabel htmlFor="distribution-origin-domain">Origin domain</FieldLabel>
              <Input
                id="distribution-origin-domain"
                autoComplete="off"
                spellCheck={false}
                placeholder="example.com"
                value={customDomain}
                onValueChange={(value) => setCustomDomain(value)}
              />
              <FieldDescription>
                Fetched over HTTPS. The instance reaches only origins it serves itself; any other
                answers 502.
              </FieldDescription>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="distribution-root-object">
              Default root object (optional)
            </FieldLabel>
            <Input
              id="distribution-root-object"
              autoComplete="off"
              spellCheck={false}
              value={defaultRootObject}
              onValueChange={(value) => setDefaultRootObject(value)}
            />
            <FieldDescription>What a request for / fetches.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Viewer protocol policy</FieldLabel>
            <Select
              value={viewerProtocol}
              onValueChange={(next) => {
                const picked = distributionViewerProtocolPolicies.find((p) => p === next)
                setViewerProtocol(picked ?? "redirect-to-https")
              }}
            >
              <SelectTrigger aria-label="Viewer protocol policy" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {distributionViewerProtocolPolicies.map((policy) => (
                  <SelectItem key={policy} value={policy} label={viewerProtocolLabels[policy]}>
                    {viewerProtocolLabels[policy]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Cache policy</FieldLabel>
            <Select
              value={caching}
              onValueChange={(next) => setCaching(next === "disabled" ? "disabled" : "optimized")}
            >
              <SelectTrigger aria-label="Cache policy" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(cachingLabels) as DistributionCaching[]).map((option) => (
                  <SelectItem key={option} value={option} label={cachingLabels[option]}>
                    {cachingLabels[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="distribution-comment">Comment (optional)</FieldLabel>
            <Input
              id="distribution-comment"
              autoComplete="off"
              value={comment}
              onValueChange={(value) => setComment(value)}
            />
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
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
