import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"

/** A JSON document being typed, with what's wrong with it shown underneath. */
export function JsonDocumentField({
  id,
  label,
  value,
  onChange,
  problem,
  description,
}: {
  /** The textarea's id, for its label. */
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  /** What's wrong with the document, or undefined when it looks right. */
  problem: string | undefined
  description?: string
}) {
  return (
    <Field data-invalid={problem ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        spellCheck={false}
        className="max-h-96 min-h-48 font-mono text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={problem ? true : undefined}
      />
      {description && <FieldDescription>{description}</FieldDescription>}
      {problem && <FieldError>{problem}</FieldError>}
    </Field>
  )
}
