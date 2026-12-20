import { PlayIcon } from "lucide-react"
import { useState } from "react"

import { plainItem } from "@/api/dynamodb/attribute-values"
import { useStatement, useTableNames } from "@/api/dynamodb/queries"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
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
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"
import { ItemGrid, itemsLabel } from "./item-grid"

/**
 * PartiQL, DynamoDB's SQL-like language: one statement at a time, through
 * ExecuteStatement. A SELECT shows its items; INSERT, UPDATE and DELETE write.
 */
export function PartiqlPage() {
  const instance = useHealthyInstance()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="partiql-title">
      <PageBreadcrumb crumbs={[{ label: "DynamoDB" }, { label: "PartiQL editor" }]} />
      <h1 id="partiql-title" className="font-heading text-lg font-medium">
        PartiQL editor
      </h1>
      {instance && <Editor instance={instance} />}
    </section>
  )
}

function Editor({ instance }: { instance: string }) {
  const tables = useTableNames(instance)
  const [statement, setStatement] = useState("")
  // Each Run gets its own ID, so running one statement twice runs it twice.
  const [run, setRun] = useState<{ statement: string; id: number }>()

  function pick(table: string) {
    setStatement(`SELECT * FROM "${table}"`)
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          setRun({ statement: statement.trim(), id: (run?.id ?? 0) + 1 })
        }}
      >
        <div className="flex flex-wrap items-end gap-2">
          <Field className="w-64">
            <FieldLabel>Table</FieldLabel>
            <Select value={null} onValueChange={(next) => next && pick(next as string)}>
              <SelectTrigger aria-label="Start from a table" className="w-full">
                <SelectValue placeholder="SELECT * FROM a table" />
              </SelectTrigger>
              <SelectContent>
                {(tables.data ?? []).map((name) => (
                  <SelectItem key={name} value={name} label={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="statement">Statement</FieldLabel>
          <Textarea
            id="statement"
            spellCheck={false}
            className="min-h-28 font-mono text-xs"
            placeholder={`SELECT * FROM "orders" WHERE pk = 'CUST#1'`}
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey))
                e.currentTarget.form?.requestSubmit()
            }}
          />
          <FieldDescription>
            Table names in double quotes, strings in single quotes. A SELECT with the partition key
            in its WHERE reads one partition; without, it scans the table. Ctrl+Enter runs.
          </FieldDescription>
        </Field>
        <Button type="submit" className="self-start" disabled={statement.trim() === ""}>
          <PlayIcon data-icon="inline-start" />
          Run
        </Button>
      </form>
      {run && <Result instance={instance} run={run} />}
    </div>
  )
}

function Result({ instance, run }: { instance: string; run: { statement: string; id: number } }) {
  const result = useStatement(instance, run)
  if (result.isPending) return <Skeleton className="h-32" />
  if (result.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>The statement failed</AlertTitle>
        <AlertDescription>{errorMessage(result.error)}</AlertDescription>
      </Alert>
    )
  }
  const items = result.data.pages.flatMap((p) => p.items)
  const select = /^\s*select\b/i.test(run.statement)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span role="status">
          {select || items.length > 0 ? `${itemsLabel(items.length)} returned.` : "Done."}
          {result.hasNextPage ? " There are more." : ""}
        </span>
        {items.length > 0 && (
          <CopyButton
            text={JSON.stringify(items.map(plainItem), null, 2)}
            what="the items returned, as JSON"
          />
        )}
      </div>
      {items.length > 0 && <ItemGrid label="Statement items" items={items} keyNames={[]} />}
      {result.hasNextPage && (
        <Button
          variant="outline"
          className="self-start"
          disabled={result.isFetchingNextPage}
          onClick={() => result.fetchNextPage()}
        >
          {result.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  )
}
