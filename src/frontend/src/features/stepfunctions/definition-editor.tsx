import { useEffect, useState } from "react"
import { useValidation } from "@/api/stepfunctions/queries"
import type { RegionParams } from "@/api/types"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"

/** How long typing must pause before the definition is checked. */
const settleMs = 500

/**
 * A definition's JSON, checked by ValidateStateMachineDefinition once typing
 * pauses: what it finds (a Next to no state, no end) shows under it.
 */
export function DefinitionEditor({
  where,
  type,
  value,
  onChange,
}: {
  where: RegionParams
  type: string
  value: string
  onChange: (next: string) => void
}) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), settleMs)
    return () => clearTimeout(timer)
  }, [value])
  const check = useValidation(where, settled, type)

  return (
    <Field data-invalid={check.data && !check.data.ok ? true : undefined}>
      <FieldLabel htmlFor="definition">Definition</FieldLabel>
      <Textarea
        id="definition"
        spellCheck={false}
        className="min-h-80 font-mono text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <div role="status" aria-label="Definition check">
        {check.isError && <FieldError>{errorMessage(check.error)}</FieldError>}
        {check.data?.ok && settled === value && (
          <FieldDescription>Amazon States Language; the definition checks out.</FieldDescription>
        )}
        {check.data && !check.data.ok && (
          <ul className="flex flex-col gap-1 text-sm text-destructive">
            {check.data.diagnostics.map((d) => (
              <li key={`${d.location ?? ""}${d.message}`}>
                {d.message}
                {d.location && <span className="font-mono text-xs"> at {d.location}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Field>
  )
}
