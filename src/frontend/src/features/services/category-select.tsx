import { type Category, categories } from "@/api/types"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

/** The category filter's value for every category. */
export const allCategories = "all"

/** A category to show only its services, or every category. */
export type CategoryFilter = Category | typeof allCategories

/** Whether a service in category passes the filter. */
export function inCategory(filter: CategoryFilter, category: Category): boolean {
  return filter === allCategories || filter === category
}

/** The category filter Choose services and the catalog share. */
export function CategorySelect({
  value,
  onChange,
}: {
  value: CategoryFilter
  onChange: (value: CategoryFilter) => void
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => onChange((next as Category | null) ?? allCategories)}
    >
      <SelectTrigger aria-label="Category" className="w-64">
        <SelectValue />
      </SelectTrigger>
      {/* Below the trigger: aligning the chosen item with it, the long list overflows
          the window and keeps moving, so an option can't be clicked. */}
      <SelectContent alignItemWithTrigger={false}>
        <SelectItem value={allCategories} label="All categories">
          All categories
        </SelectItem>
        {categories.map((c) => (
          <SelectItem key={c} value={c} label={c}>
            {c}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
