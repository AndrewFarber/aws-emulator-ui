import { MinusIcon, PlusIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { Pair } from "./objects"

/** Keys and values to edit: an object's tags or its user metadata. what names one: "tag". */
export function PairsEditor({
  pairs,
  onChange,
  what,
}: {
  pairs: Pair[]
  onChange: (pairs: Pair[]) => void
  what: string
}) {
  const update = (index: number, change: Partial<Pair>) =>
    onChange(pairs.map((pair, i) => (i === index ? { ...pair, ...change } : pair)))
  return (
    <div className="flex flex-col gap-2">
      {pairs.map((pair, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a key being edited can't be the React key
        <div key={index} className="flex items-center gap-2">
          <Input
            aria-label={`${what} ${index + 1} key`}
            className="w-40"
            value={pair.key}
            onChange={(e) => update(index, { key: e.target.value })}
          />
          <Input
            aria-label={`${what} ${index + 1} value`}
            value={pair.value}
            onChange={(e) => update(index, { value: e.target.value })}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${pair.key || `${what} ${index + 1}`}`}
            onClick={() => onChange(pairs.filter((_, i) => i !== index))}
          >
            <MinusIcon />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => onChange([...pairs, { key: "", value: "" }])}
      >
        <PlusIcon data-icon="inline-start" />
        Add {what}
      </Button>
    </div>
  )
}
