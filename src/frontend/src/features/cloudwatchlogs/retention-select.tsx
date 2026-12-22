import { retentionDays } from "@/api/cloudwatchlogs/client"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { retentionLabel } from "./format"

/** The select's value for "Never expire"; the others are numbers of days. */
const never = "never"

/** Picks how long a group keeps its events: one of CloudWatch Logs' periods, or forever. */
export function RetentionSelect({
  value,
  onChange,
  className,
}: {
  /** Days, or undefined for never expire. */
  value: number | undefined
  onChange: (days: number | undefined) => void
  className?: string
}) {
  const options = [
    { value: never, label: retentionLabel(undefined) },
    ...retentionDays.map((days) => ({ value: String(days), label: retentionLabel(days) })),
  ]
  return (
    <Select
      value={value ? String(value) : never}
      onValueChange={(next) => onChange(!next || next === never ? undefined : Number(next))}
    >
      <SelectTrigger aria-label="Retention" className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} label={option.label}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
