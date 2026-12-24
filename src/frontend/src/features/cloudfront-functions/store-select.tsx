import { useKeyValueStores } from "@/api/cloudfront-functions/queries"
import type { RegionParams } from "@/api/types"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

/** The select's value for "no store". */
const noStore = "none"

/**
 * Picks the key value store a function reads with cf.kvs(), or none. A
 * function can be associated with at most one store.
 */
export function StoreSelect({
  where,
  value,
  onChange,
  disabled,
}: {
  where: RegionParams
  /** The store's ARN, or undefined for none. */
  value: string | undefined
  onChange: (arn: string | undefined) => void
  disabled?: boolean
}) {
  const stores = useKeyValueStores(where)
  const options = [
    { value: noStore, label: "None" },
    ...(stores.data ?? []).map((store) => ({ value: store.arn, label: store.name })),
  ]

  function onValueChange(next: string | null) {
    const arn = next ?? noStore
    onChange(arn === noStore ? undefined : arn)
  }

  return (
    <Field>
      <FieldLabel>Key value store</FieldLabel>
      <Select value={value ?? noStore} onValueChange={(next) => onValueChange(next as string)}>
        <SelectTrigger aria-label="Key value store" className="w-full" disabled={disabled}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value} label={o.label}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>
        {disabled
          ? "Only cloudfront-js-2.0 functions can read a key value store."
          : "The function reads it with cf.kvs() from the cloudfront module."}
      </FieldDescription>
    </Field>
  )
}
