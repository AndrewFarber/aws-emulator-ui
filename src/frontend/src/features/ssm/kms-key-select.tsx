import { useKmsKeys } from "@/api/kms/queries"
import type { RegionParams } from "@/api/types"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { defaultKey } from "./values"

/**
 * Picks a SecureString's KMS key from the instance's enabled symmetric
 * encryption keys (read through the KMS console's client), or SSM's default
 * key (alias/aws/ssm). The value is the key's first alias, else its ID.
 */
export function KmsKeySelect({
  where,
  value,
  onChange,
}: {
  where: RegionParams
  value: string
  onChange: (value: string) => void
}) {
  const keys = useKmsKeys(where)
  if (keys.isPending) return <Skeleton className="h-8" />
  if (keys.isError) {
    return (
      <p className="text-sm text-destructive">
        Couldn't list the instance's KMS keys: {errorMessage(keys.error)}
      </p>
    )
  }
  const usable = keys.data.filter(
    (k) => k.state === "Enabled" && k.usage === "ENCRYPT_DECRYPT" && k.spec === "SYMMETRIC_DEFAULT",
  )
  const options = [
    { value: defaultKey, label: "Default key (alias/aws/ssm)" },
    ...usable.map((k) => ({ value: k.aliases[0] ?? k.id, label: k.aliases[0] ?? k.id })),
  ]
  // A key named some other way (a copied parameter's ARN) stays pickable as it is.
  if (!options.some((o) => o.value === value)) options.push({ value, label: value })
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => onChange((next as string | null) ?? defaultKey)}
    >
      <SelectTrigger aria-label="KMS key" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} label={o.label}>
            <span className="font-mono text-xs">{o.label}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
