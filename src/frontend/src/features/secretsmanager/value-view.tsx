import type { SecretValue } from "@/api/secretsmanager/client"
import { CopyButton } from "@/components/copy-button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { resolveReference } from "./references"
import { valueView } from "./value-draft"

/**
 * A revealed value: a JSON object's fields as a table, each with a copy
 * button (and, for the current value, its CloudFormation reference), other
 * JSON formatted, other text as is, and a binary value as base64. Copying
 * happens only when a person presses a copy button.
 */
export function ValueView({
  value,
  label,
  resolveName,
}: {
  value: SecretValue
  /** The table's or the block's accessible name: "Secret value". */
  label: string
  /** The secret's name, for each field's {{resolve:…}} reference; only for the current value. */
  resolveName?: string
}) {
  if (value.binary !== undefined) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 text-sm">
          <span>Binary, {value.binaryBytes} bytes, shown as base64.</span>
          <CopyButton text={value.binary} what="value as base64" />
        </div>
        <TextBlock label={label} text={value.binary} />
      </div>
    )
  }
  const text = value.text ?? ""
  const view = valueView(text)
  if (view.kind !== "fields") {
    return (
      <div className="flex flex-col gap-2">
        <div>
          <CopyButton text={text} what="whole value" />
        </div>
        <TextBlock label={label} text={view.text} />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            <TableHead>Key</TableHead>
            <TableHead>Value</TableHead>
            <TableHead className="w-24">
              <span className="sr-only">Copy</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {view.fields.map((field) => (
            <TableRow key={field.key}>
              <TableCell className="font-mono text-xs">{field.key}</TableCell>
              <TableCell className="font-mono text-xs break-all whitespace-pre-wrap">
                {field.value}
              </TableCell>
              <TableCell>
                <div className="flex justify-end">
                  <CopyButton text={field.value} what={`value of ${field.key}`} />
                  {resolveName !== undefined && (
                    <CopyButton
                      text={resolveReference(resolveName, field.key)}
                      what={`reference to ${field.key}`}
                    />
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <CopyButton text={text} what="whole value" />
        <span>
          The whole value, as JSON
          {resolveName !== undefined && "; beside each field, its value and its reference"}
        </span>
      </div>
    </div>
  )
}

function TextBlock({ label, text }: { label: string; text: string }) {
  return (
    <section aria-label={label}>
      <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
        {text}
      </pre>
    </section>
  )
}
