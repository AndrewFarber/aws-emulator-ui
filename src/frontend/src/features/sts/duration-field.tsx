import { useId } from "react"

import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

/** The shortest session STS allows, in seconds. */
export const shortestSession = 900

/** The longest session this page offers, in seconds: a role's default maximum. */
export const longestSession = 3600

/** The typed duration as whole seconds, or undefined when it's out of range. */
export function parseDuration(typed: string): number | undefined {
  const seconds = Number(typed)
  if (!Number.isInteger(seconds)) return undefined
  if (seconds < shortestSession || seconds > longestSession) return undefined
  return seconds
}

/** How long the credentials last, in seconds. */
export function DurationField({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const id = useId()
  const invalid = parseDuration(value) === undefined
  return (
    <Field className="max-w-48">
      <FieldLabel htmlFor={id}>Duration (seconds)</FieldLabel>
      <Input
        id={id}
        type="number"
        min={shortestSession}
        max={longestSession}
        aria-invalid={invalid}
        value={value}
        onValueChange={(next) => onChange(next)}
      />
      <FieldDescription>
        {shortestSession} to {longestSession}.
      </FieldDescription>
    </Field>
  )
}
