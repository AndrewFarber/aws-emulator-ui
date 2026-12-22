import { PlusIcon, XIcon } from "lucide-react"

import type { Dimension } from "@/api/cloudwatch/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

/** Edits a metric's dimensions as name and value rows. */
export function DimensionRows({
  dimensions,
  onChange,
}: {
  dimensions: Dimension[]
  onChange: (dimensions: Dimension[]) => void
}) {
  function change(index: number, update: Partial<Dimension>) {
    onChange(dimensions.map((d, i) => (i === index ? { ...d, ...update } : d)))
  }

  function remove(index: number) {
    onChange(dimensions.filter((_, i) => i !== index))
  }

  function add() {
    onChange([...dimensions, { name: "", value: "" }])
  }

  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium">Dimensions (optional)</legend>
      {dimensions.map((d, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are only added at the end and removed by position
        <div key={i} className="flex items-center gap-2">
          <Input
            aria-label={`Dimension ${i + 1} name`}
            placeholder="Name, e.g. Host"
            autoComplete="off"
            spellCheck={false}
            value={d.name}
            onValueChange={(value) => change(i, { name: value })}
          />
          <Input
            aria-label={`Dimension ${i + 1} value`}
            placeholder="Value, e.g. web-1"
            autoComplete="off"
            spellCheck={false}
            value={d.value}
            onValueChange={(value) => change(i, { value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove dimension ${i + 1}`}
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
        Add dimension
      </Button>
    </fieldset>
  )
}

/** The rows with a name, trimmed; rows left without one are dropped. */
export function namedDimensions(dimensions: Dimension[]): Dimension[] {
  const named = dimensions.filter((d) => d.name.trim() !== "")
  return named.map((d) => ({ name: d.name.trim(), value: d.value.trim() }))
}
