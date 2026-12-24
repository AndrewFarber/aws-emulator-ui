import { useKmsKeys } from "@/api/kms/queries"
import type { RegionParams } from "@/api/types"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"

/** The select's value for the default key, aws/secretsmanager (no KmsKeyId sent). */
const defaultKey = "default"

/**
 * Picks the KMS key that encrypts a secret, from the instance's own enabled
 * symmetric keys, by ARN; value "" is the default key, aws/secretsmanager. A
 * value that isn't one of them (a key ID or alias the secret has) stays a choice.
 */
export function KmsKeyField({
  where,
  value,
  onChange,
}: {
  where: RegionParams
  value: string
  onChange: (kmsKeyId: string) => void
}) {
  const keys = useKmsKeys(where)

  if (keys.isPending) {
    return <Skeleton className="h-8" />
  }
  if (keys.isError) {
    return <FieldError>Couldn't list KMS keys: {errorMessage(keys.error)}</FieldError>
  }

  // A secret is encrypted with a symmetric encryption key the account manages.
  const usable = keys.data.filter(
    (k) => !k.awsManaged && k.state === "Enabled" && k.spec === "SYMMETRIC_DEFAULT",
  )
  const choices = usable.map((k) => ({ value: k.arn, label: k.aliases[0] ?? k.id }))
  const known = value === "" || choices.some((c) => c.value === value)
  if (!known) choices.unshift({ value, label: value })

  return (
    <Field>
      <FieldLabel>KMS key</FieldLabel>
      <Select
        value={value === "" ? defaultKey : value}
        onValueChange={(next) => {
          const chosen = (next as string | null) ?? defaultKey
          onChange(chosen === defaultKey ? "" : chosen)
        }}
      >
        <SelectTrigger aria-label="KMS key" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={defaultKey} label="aws/secretsmanager (default)">
            aws/secretsmanager (default)
          </SelectItem>
          {choices.map((c) => (
            <SelectItem key={c.value} value={c.value} label={c.label}>
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>
        {usable.length === 0
          ? "The instance has no keys of its own; create one in the KMS console to use it here."
          : "The instance's enabled symmetric keys, or the default key."}
      </FieldDescription>
    </Field>
  )
}
