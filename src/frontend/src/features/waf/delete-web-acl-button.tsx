import { Trash2Icon } from "lucide-react"
import type { RegionParams } from "@/api/types"

import type { WafWebAclSummary } from "@/api/waf/client"
import { useDeleteWafWebAcl } from "@/api/waf/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { wafErrorMessage } from "./errors"

/**
 * Deletes a web ACL, with the lock token it has when the delete runs. WAF
 * refuses while it is in front of a resource, so the dialog says so.
 */
export function DeleteWebAclButton({
  where,
  acl,
  onDeleted,
}: {
  where: RegionParams
  acl: WafWebAclSummary
  onDeleted?: () => void
}) {
  const remove = useDeleteWafWebAcl(where)
  const what = `web ACL ${acl.name}`

  async function confirm() {
    try {
      await remove.mutateAsync(acl)
    } catch (err) {
      throw new Error(wafErrorMessage(err))
    }
    onDeleted?.()
  }

  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />}
      title={`Delete ${what}?`}
      description="This can't be undone. WAF won't delete a web ACL that is still in front of a resource: remove its associations first."
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes ${what}`}
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={confirm}
    >
      <Trash2Icon />
    </ConfirmButton>
  )
}
