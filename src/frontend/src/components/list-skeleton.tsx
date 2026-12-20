import { Skeleton } from "@/components/ui/skeleton"

/** A list still loading, as list pages show it: two rows' worth of placeholder. */
export function ListSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-8" />
      <Skeleton className="h-8" />
    </div>
  )
}
