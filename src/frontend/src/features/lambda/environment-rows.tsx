import { PlusIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

/** One environment variable as the form edits it. */
export type EnvironmentRow = { key: string; value: string }

/** A function's variables as rows, in name order. */
export function environmentRows(variables: Record<string, string>): EnvironmentRow[] {
  const names = Object.keys(variables).sort()
  return names.map((key) => ({ key, value: variables[key] }))
}

/** The rows as Lambda takes them; rows left without a name are dropped. */
export function environmentVariables(rows: EnvironmentRow[]): Record<string, string> {
  const named = rows.filter((row) => row.key.trim() !== "")
  return Object.fromEntries(named.map((row) => [row.key.trim(), row.value]))
}

/** Edits a function's environment variables as name and value rows. */
export function EnvironmentRows({
  rows,
  onChange,
}: {
  rows: EnvironmentRow[]
  onChange: (rows: EnvironmentRow[]) => void
}) {
  function change(index: number, update: Partial<EnvironmentRow>) {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...update } : row)))
  }

  function remove(index: number) {
    onChange(rows.filter((_, i) => i !== index))
  }

  function add() {
    onChange([...rows, { key: "", value: "" }])
  }

  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium">Environment variables (optional)</legend>
      {rows.map((row, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are only added at the end and removed by position
        <div key={i} className="flex items-center gap-2">
          <Input
            aria-label={`Variable ${i + 1} name`}
            placeholder="Name, e.g. STAGE"
            autoComplete="off"
            spellCheck={false}
            value={row.key}
            onValueChange={(value) => change(i, { key: value })}
          />
          <Input
            aria-label={`Variable ${i + 1} value`}
            placeholder="Value"
            autoComplete="off"
            spellCheck={false}
            value={row.value}
            onValueChange={(value) => change(i, { value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove variable ${i + 1}`}
            onClick={() => remove(i)}
          >
            <XIcon />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={add}
      >
        <PlusIcon data-icon="inline-start" />
        Add variable
      </Button>
      <p className="text-sm text-muted-foreground">
        Names start with a letter, then letters, digits or underscores (at least two characters).
      </p>
    </fieldset>
  )
}
