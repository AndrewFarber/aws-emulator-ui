import { useId } from "react"

import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

/** Lambda's limits on memory (MB) and timeout (seconds). */
export const memoryLimits = { min: 128, max: 10_240 }
export const timeoutLimits = { min: 1, max: 900 }

/** Whether text is a whole number within limits. */
export function isWithin(text: string, limits: { min: number; max: number }): boolean {
  const value = Number(text)
  return Number.isInteger(value) && value >= limits.min && value <= limits.max
}

/** A function's memory and timeout, side by side, as text the form checks with isWithin. */
export function MemoryTimeoutFields({
  memory,
  timeout,
  onMemoryChange,
  onTimeoutChange,
}: {
  memory: string
  timeout: string
  onMemoryChange: (memory: string) => void
  onTimeoutChange: (timeout: string) => void
}) {
  const memoryId = useId()
  const timeoutId = useId()
  const memoryValid = isWithin(memory, memoryLimits)
  const timeoutValid = isWithin(timeout, timeoutLimits)

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field data-invalid={!memoryValid || undefined}>
        <FieldLabel htmlFor={memoryId}>Memory (MB)</FieldLabel>
        <Input
          id={memoryId}
          type="number"
          min={memoryLimits.min}
          max={memoryLimits.max}
          value={memory}
          onValueChange={(value) => onMemoryChange(value)}
          aria-invalid={!memoryValid || undefined}
        />
        <FieldDescription>
          {memoryLimits.min} to {memoryLimits.max}.
        </FieldDescription>
      </Field>
      <Field data-invalid={!timeoutValid || undefined}>
        <FieldLabel htmlFor={timeoutId}>Timeout (seconds)</FieldLabel>
        <Input
          id={timeoutId}
          type="number"
          min={timeoutLimits.min}
          max={timeoutLimits.max}
          value={timeout}
          onValueChange={(value) => onTimeoutChange(value)}
          aria-invalid={!timeoutValid || undefined}
        />
        <FieldDescription>
          {timeoutLimits.min} to {timeoutLimits.max}.
        </FieldDescription>
      </Field>
    </div>
  )
}
