import { ClipboardPasteIcon } from "lucide-react"
import { useState } from "react"
import { type ParameterType, parameterTypes } from "@/api/ssm/client"
import { usePasteParameters } from "@/api/ssm/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"
import { typeDescriptions } from "./create-parameter-dialog"
import { parameterCount, parsePasted, pasteFormat } from "./values"

/** The preview lists at most this many names, then how many more. */
const previewNames = 12

/**
 * Seeds parameters under the open path from pasted text: a JSON object
 * (nested keys joined with /) or .env lines, one type for all, one
 * PutParameter each. A name that exists fails unless Overwrite is ticked,
 * which writes a new version of it.
 */
export function PasteParametersDialog({ where, path }: { where: RegionParams; path: string }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [type, setType] = useState<ParameterType>("String")
  const [overwrite, setOverwrite] = useState(false)
  const paste = usePasteParameters(where)
  const parsed = parsePasted(text, path)
  const count = parsed.parameters.length

  function onOpenChange(next: boolean) {
    if (paste.isPending) return
    setOpen(next)
    if (!next) {
      setText("")
      setType("String")
      setOverwrite(false)
      paste.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let failures: Array<{ name: string; error: unknown }>
    try {
      failures = await paste.mutateAsync({ parameters: parsed.parameters, type, overwrite })
    } catch {
      return // shown under the form
    }
    if (failures.length === 0) {
      toast.success(`Wrote ${parameterCount(count)} under ${path}`)
      onOpenChange(false)
    }
  }

  const failures = paste.data ?? []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <ClipboardPasteIcon data-icon="inline-start" />
        Paste parameters
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Paste parameters under {path}</DialogTitle>
            <DialogDescription>
              One parameter per key or line, each named under {path}. In {whereText(where)} only;
              nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="paste-text">JSON object or .env lines</FieldLabel>
            <Textarea
              id="paste-text"
              autoFocus
              required
              spellCheck={false}
              className="min-h-32 font-mono text-xs"
              placeholder={'{"db": {"host": "localhost"}, "debug": "true"}\nor\nDB_HOST=localhost'}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <FieldDescription>
              {text.trim() === ""
                ? "Nested JSON keys are joined with /: db/host."
                : `Read as ${pasteFormat(text) === "json" ? "JSON" : ".env lines"}.`}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Type of every parameter</FieldLabel>
            <Select
              value={type}
              onValueChange={(next) => setType((next as ParameterType | null) ?? "String")}
            >
              <SelectTrigger aria-label="Type of every parameter" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {parameterTypes.map((t) => (
                  <SelectItem key={t} value={t} label={t}>
                    {t}
                    <span className="text-muted-foreground">{typeDescriptions[t]}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {type === "SecureString" && (
              <FieldDescription>Each is encrypted with SSM's default key.</FieldDescription>
            )}
          </Field>
          <Label className="font-normal">
            <Checkbox checked={overwrite} onCheckedChange={(next) => setOverwrite(next === true)} />
            Overwrite: a name that exists gets a new version (otherwise it fails)
          </Label>
          {count > 0 && (
            <section aria-label="Preview" className="flex flex-col gap-1 text-sm">
              <h3 className="font-medium">{parameterCount(count)}</h3>
              <ul className="font-mono text-xs">
                {parsed.parameters.slice(0, previewNames).map((p) => (
                  <li key={p.name} className="truncate">
                    {p.name}
                  </li>
                ))}
              </ul>
              {count > previewNames && (
                <p className="text-xs text-muted-foreground">and {count - previewNames} more</p>
              )}
            </section>
          )}
          {parsed.problems.length > 0 && (
            <FieldError>Left out: {parsed.problems.join(" ")}</FieldError>
          )}
          {failures.length > 0 && (
            <FieldError>
              Wrote {count - failures.length} of {count}. These failed:{" "}
              {failures.map((f) => `${f.name} (${errorMessage(f.error)})`).join("; ")}
            </FieldError>
          )}
          {paste.isError && <FieldError>{errorMessage(paste.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={count === 0 || paste.isPending}>
              {paste.isPending ? "Writing…" : `Write ${parameterCount(count)}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
