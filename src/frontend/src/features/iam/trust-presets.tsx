import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  accountTrustPolicy,
  serviceTrustPolicy,
  type TrustedService,
  trustedServices,
} from "../../api/iam/policies"

/**
 * Fills a trust policy in from a preset: an AWS service, or any principal in
 * this account. The account is undefined until it has loaded.
 */
export function TrustPresets({
  account,
  onPick,
}: {
  account?: string
  onPick: (trustPolicy: string) => void
}) {
  const [service, setService] = useState<TrustedService>(trustedServices[0])

  function onServiceChange(next: TrustedService) {
    setService(next)
    onPick(serviceTrustPolicy(next))
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-2 text-sm font-medium">Trusted entity preset</legend>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={service}
          onValueChange={(next) => onServiceChange((next as TrustedService | null) ?? service)}
        >
          <SelectTrigger aria-label="AWS service" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {trustedServices.map((s) => (
              <SelectItem key={s} value={s} label={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onPick(serviceTrustPolicy(service))}
        >
          AWS service
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={account === undefined}
          onClick={() => account && onPick(accountTrustPolicy(account))}
        >
          This account
        </Button>
      </div>
    </fieldset>
  )
}
