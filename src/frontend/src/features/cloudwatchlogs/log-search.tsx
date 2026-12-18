import { SearchIcon } from "lucide-react"
import { useState } from "react"

import { useLogSearch } from "@/api/cloudwatchlogs/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { LogEventLines } from "./log-event-lines"

const minute = 60_000

/** How far back a search looks; "all" has no start time. */
const ranges = [
  { value: "15m", label: "Last 15 minutes", ms: 15 * minute },
  { value: "1h", label: "Last hour", ms: 60 * minute },
  { value: "24h", label: "Last 24 hours", ms: 24 * 60 * minute },
  { value: "all", label: "All time", ms: undefined },
] as const

type Range = (typeof ranges)[number]["value"]

/** Searches every stream of a group with FilterLogEvents, a page at a time. */
export function LogSearch({ instance, group }: { instance: string; group: string }) {
  const [pattern, setPattern] = useState("")
  const [range, setRange] = useState<Range>("1h")
  // The search last submitted; nothing is searched before the first.
  const [search, setSearch] = useState<{ pattern: string; startTime?: number } | undefined>(
    undefined,
  )
  const found = useLogSearch(instance, group, search)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const ms = ranges.find((r) => r.value === range)?.ms
    // The start time is fixed when the search runs, so "Load more" continues the same search.
    setSearch({ pattern: pattern.trim(), startTime: ms ? Date.now() - ms : undefined })
  }

  const events = found.data?.pages.flatMap((page) => page.events) ?? []
  const lines = events.map((e) => ({
    key: e.id,
    timestamp: e.timestamp,
    stream: e.stream,
    message: e.message,
  }))

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Filter pattern"
          placeholder='Filter pattern, e.g. ERROR or "timed out"; empty for every event'
          autoComplete="off"
          spellCheck={false}
          className="min-w-64 flex-1 font-mono"
          value={pattern}
          onValueChange={(value) => setPattern(value)}
        />
        <Select value={range} onValueChange={(next) => setRange((next as Range | null) ?? "1h")}>
          <SelectTrigger aria-label="Time range" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ranges.map((r) => (
              <SelectItem key={r.value} value={r.value} label={r.label}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" disabled={found.isFetching}>
          <SearchIcon data-icon="inline-start" />
          Search
        </Button>
      </form>
      {found.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't search</AlertTitle>
          <AlertDescription>{errorMessage(found.error)}</AlertDescription>
        </Alert>
      )}
      {search && found.isPending && <Skeleton className="h-96" />}
      {found.data && (
        <>
          <p className="text-xs text-muted-foreground">
            {events.length} events found{found.hasNextPage ? " so far" : ""}, oldest first.
          </p>
          <LogEventLines
            label={`Events found in ${group}`}
            lines={lines}
            follow={false}
            empty="No events match."
          />
          {found.hasNextPage && (
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              disabled={found.isFetchingNextPage}
              onClick={() => void found.fetchNextPage()}
            >
              {found.isFetchingNextPage ? "Loading…" : "Load more"}
            </Button>
          )}
        </>
      )}
    </div>
  )
}
