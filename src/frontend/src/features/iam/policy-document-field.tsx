import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { policyDocumentProblem } from "../../api/iam/policies"

/** A JSON policy document being typed, with what's wrong with it shown underneath. */
export function PolicyDocumentField({
  id,
  label,
  value,
  onChange,
  description,
}: {
  /** The textarea's id, for its label. */
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  description?: string
}) {
  const problem = policyDocumentProblem(value)
  return (
    <Field data-invalid={problem ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        spellCheck={false}
        className="max-h-80 min-h-40 font-mono text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={problem ? true : undefined}
      />
      {description && <FieldDescription>{description}</FieldDescription>}
      {problem && <FieldError>{problem}</FieldError>}
    </Field>
  )
}

/** A policy document shown read-only. */
export function PolicyDocumentView({ document }: { document: string }) {
  return (
    <pre className="max-h-96 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap break-all">
      {document}
    </pre>
  )
}
