import { useState } from "react"
import type { DistributionDetails } from "@/api/cloudfront/client"
import { useSetDistributionWebAcl } from "@/api/cloudfront/queries"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** Sets or removes the web ACL that protects a distribution. */
export function WebAclDialog({
  where,
  distribution,
}: {
  where: RegionParams
  distribution: DistributionDetails
}) {
  const [open, setOpen] = useState(false)
  const [webAclId, setWebAclId] = useState(distribution.webAclId)
  const save = useSetDistributionWebAcl(where, distribution.id)

  function onOpenChange(next: boolean) {
    if (!next && save.isPending) return
    setOpen(next)
    // Start from the current value each time it opens.
    setWebAclId(distribution.webAclId)
    save.reset()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await save.mutateAsync(webAclId)
    } catch {
      return // shown under the form
    }
    toast.success(webAclId.trim() ? "Set the web ACL" : "Removed the web ACL")
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Edit web ACL</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Web ACL of distribution {distribution.id}</DialogTitle>
            <DialogDescription>
              AWS WAF inspects each viewer request with this web ACL before CloudFront answers it.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="distribution-web-acl">Web ACL ARN</FieldLabel>
            <Input
              id="distribution-web-acl"
              autoComplete="off"
              spellCheck={false}
              className="font-mono text-xs"
              placeholder="arn:aws:wafv2:us-east-1:000000000000:global/webacl/…"
              value={webAclId}
              onValueChange={(value) => setWebAclId(value)}
            />
            <FieldDescription>
              A web ACL with the CLOUDFRONT scope, from the WAF page. Leave empty to remove it.
            </FieldDescription>
          </Field>
          {save.isError && <FieldError>{errorMessage(save.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
