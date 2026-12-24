import { cloudFrontScopeRegion, type WafScope, wafScopes } from "@/api/waf/client"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

/** The label each scope shows. */
export function scopeLabel(scope: WafScope): string {
  return wafScopes.find((s) => s.value === scope)?.label ?? scope
}

/** Picks a WAF scope: Regional or CloudFront. */
export function ScopeSelect({
  value,
  onChange,
  className,
}: {
  value: WafScope
  onChange: (scope: WafScope) => void
  className?: string
}) {
  return (
    // items on the root, so the trigger shows the label before the list first opens.
    <Select
      items={wafScopes}
      value={value}
      onValueChange={(next) => onChange((next as WafScope | null) ?? value)}
    >
      <SelectTrigger aria-label="Scope" className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {wafScopes.map((s) => (
          <SelectItem key={s.value} value={s.value} label={s.label}>
            {s.label}
            {/* AWS keeps the CloudFront scope in one region, whichever is chosen (rule 16). */}
            {s.value === "CLOUDFRONT" && (
              <span className="text-muted-foreground">in {cloudFrontScopeRegion}</span>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
