import { MinusIcon, PlusIcon } from "lucide-react"

import {
  type AttributeRow,
  type AttributeType,
  attributeTypes,
  maxMessageAttributes,
} from "@/api/sqs/send"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

/** A message's attributes to send: a name, a data type and a value each; Binary is base64. */
export function AttributeRows({
  rows,
  onChange,
}: {
  rows: AttributeRow[]
  onChange: (rows: AttributeRow[]) => void
}) {
  const update = (index: number, change: Partial<AttributeRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...change } : row)))
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a name being edited can't be the React key
        <div key={index} className="flex items-center gap-2">
          <Input
            aria-label={`Attribute ${index + 1} name`}
            className="w-32"
            value={row.name}
            onValueChange={(value) => update(index, { name: value })}
          />
          <Select
            value={row.dataType}
            onValueChange={(next) => update(index, { dataType: next as AttributeType })}
          >
            <SelectTrigger aria-label={`Attribute ${index + 1} type`} className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {attributeTypes.map((type) => (
                <SelectItem key={type} value={type} label={type}>
                  {type}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            aria-label={`Attribute ${index + 1} value`}
            placeholder={row.dataType === "Binary" ? "base64" : undefined}
            value={row.value}
            onValueChange={(value) => update(index, { value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${row.name || `attribute ${index + 1}`}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <MinusIcon />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={rows.length >= maxMessageAttributes}
        onClick={() => onChange([...rows, { name: "", dataType: "String", value: "" }])}
      >
        <PlusIcon data-icon="inline-start" />
        Add attribute
      </Button>
    </div>
  )
}
