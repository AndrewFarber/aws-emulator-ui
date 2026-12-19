import { useId, useState } from "react"

import { logs } from "@/api/cloudwatchlogs/client"
import { useInsightsResults, useLogGroupFields } from "@/api/cloudwatchlogs/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"
import { defaultQuery, queryRanges, queryTable } from "./group-events"

/**
 * Logs Insights over one group: a query (the 20 newest events to start), a
 * range, the group's fields to add to it, results as a table that polls while
 * the query runs, and a row's full record.
 */
export function Insights({ instance, group }: { instance: string; group: string }) {
  const [query, setQuery] = useState(defaultQuery)
  const [range, setRange] = useState<string>(queryRanges[1].label)
  const [queryId, setQueryId] = useState<string>()
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<unknown>()
  const [record, setRecord] = useState<Record<string, string>>()
  const queryFieldId = useId()

  const fields = useLogGroupFields(instance, group)
  const results = useInsightsResults(instance, queryId)

  async function run() {
    const ms = queryRanges.find((r) => r.label === range)?.ms ?? queryRanges[1].ms
    const end = Date.now()
    setStarting(true)
    setStartError(undefined)
    setRecord(undefined)
    try {
      setQueryId(await logs.startQuery(instance, [group], { start: end - ms, end }, query))
    } catch (err) {
      setStartError(err)
    } finally {
      setStarting(false)
    }
  }

  async function openRecord(pointer: string) {
    try {
      setRecord(await logs.logRecord(instance, pointer))
    } catch (err) {
      setStartError(err)
    }
  }

  const table = results.data ? queryTable(results.data.results) : undefined
  const status = results.data?.status

  return (
    <div className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor={queryFieldId}>Query</FieldLabel>
        <Textarea
          id={queryFieldId}
          spellCheck={false}
          className="min-h-24 font-mono text-xs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {fields.data && fields.data.length > 0 && (
          <FieldDescription>
            Fields:{" "}
            {fields.data.map((f) => (
              <Button
                key={f.name}
                type="button"
                variant="link"
                className="h-auto px-1 font-mono text-xs"
                title={`In ${f.percent}% of events; add it to the fields`}
                onClick={() =>
                  setQuery((q) => q.replace(/^fields ([^\n]*)/, (line) => `${line}, ${f.name}`))
                }
              >
                {f.name}
              </Button>
            ))}
          </FieldDescription>
        )}
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={range} onValueChange={(next) => setRange((next as string | null) ?? range)}>
          <SelectTrigger aria-label="Time range" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {queryRanges.map((r) => (
              <SelectItem key={r.label} value={r.label} label={r.label}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button disabled={query.trim() === "" || starting} onClick={() => void run()}>
          {starting ? "Starting…" : "Run query"}
        </Button>
        {status && (
          <span role="status" className="text-sm text-muted-foreground">
            {status}
            {results.data?.matched !== undefined && ` · ${results.data.matched} matched`}
          </span>
        )}
      </div>
      {(startError !== undefined || results.isError) && (
        <Alert variant="destructive">
          <AlertTitle>The query didn&apos;t run</AlertTitle>
          <AlertDescription>{errorMessage(startError ?? results.error)}</AlertDescription>
        </Alert>
      )}
      {table && table.rows.length === 0 && status === "Complete" && (
        <p className="text-sm text-muted-foreground">No results in this range.</p>
      )}
      {table && table.rows.length > 0 && (
        <Table aria-label="Query results">
          <TableHeader>
            <TableRow>
              {table.columns.map((c) => (
                <TableHead key={c}>{c}</TableHead>
              ))}
              <TableHead className="w-20">
                <span className="sr-only">Record</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.map((row, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: results come in the order the query sorted them
              <TableRow key={i}>
                {table.columns.map((c) => (
                  <TableCell
                    key={c}
                    className="max-w-md font-mono text-xs break-all whitespace-pre-wrap"
                  >
                    {row[c] ?? ""}
                  </TableCell>
                ))}
                <TableCell>
                  {table.pointers[i] && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void openRecord(table.pointers[i])}
                    >
                      Record
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {record && (
        <section aria-label="Log record" className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">Record</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-xs">
            {Object.entries(record).map(([field, value]) => (
              <div key={field} className="contents">
                <dt className="text-muted-foreground">{field}</dt>
                <dd className="break-all whitespace-pre-wrap">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  )
}
