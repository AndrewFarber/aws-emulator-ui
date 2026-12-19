import { useId } from "react"

import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { lifetimeLabel, parseDuration } from "./lifetimes"

/** How long the credentials last, in seconds, between min and max. */
export function DurationField({
  value,
  onChange,
  min,
  max,
}: {
  value: string
  onChange: (value: string) => void
  min: number
  max: number
}) {
  const id = useId()
  const seconds = parseDuration(value, min, max)
  return (
    <Field className="max-w-64">
      <FieldLabel htmlFor={id}>Lifetime (seconds)</FieldLabel>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        aria-invalid={seconds === undefined}
        value={value}
        onValueChange={(next) => onChange(next)}
      />
      <FieldDescription>
        {seconds === undefined
          ? `${min} to ${max} (${lifetimeLabel(min)} to ${lifetimeLabel(max)}).`
          : `${lifetimeLabel(seconds)}, at most ${lifetimeLabel(max)}.`}
      </FieldDescription>
    </Field>
  )
}
