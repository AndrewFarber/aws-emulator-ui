import { useId } from "react"

import type { LambdaCode } from "@/api/lambda/client"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  defaultHandler,
  defaultRuntime,
  handlerFileName,
  inlineRuntimes,
  isValidHandler,
  runtimeLanguage,
  templateCode,
} from "./runtimes"
import { zipOneFile } from "./zip"

/** Code typed in the form: its runtime, handler and the one file's source. */
export type InlineCode = { runtime: string; handler: string; source: string }

/** The hello-world starting point for a runtime (the default one when none is given). */
export function initialInlineCode(runtime: string = defaultRuntime): InlineCode {
  const handler = defaultHandler(runtime)
  return { runtime, handler, source: templateCode(runtime, handler) }
}

/** Whether the code can be packaged: a module.function handler and some source. */
export function isInlineCodeReady(code: InlineCode): boolean {
  return isValidHandler(code.handler) && code.source.trim() !== ""
}

/** The code as a .zip package holding the handler's file, ready for Lambda. */
export function zipPackage(code: InlineCode): LambdaCode {
  const fileName = handlerFileName(code.runtime, code.handler)
  return {
    packageType: "Zip",
    runtime: code.runtime,
    handler: code.handler,
    zipFile: zipOneFile(fileName, code.source),
  }
}

/**
 * Edits a function's code in place: the runtime, the handler and the source of
 * the one file the package holds. Switching language starts over from that
 * language's hello-world handler.
 */
export function InlineCodeFields({
  code,
  onChange,
}: {
  code: InlineCode
  onChange: (code: InlineCode) => void
}) {
  const handlerId = useId()
  const sourceId = useId()

  function onRuntimeChange(runtime: string) {
    const sameLanguage = runtimeLanguage(runtime) === runtimeLanguage(code.runtime)
    onChange(sameLanguage ? { ...code, runtime } : initialInlineCode(runtime))
  }

  const fileName = handlerFileName(code.runtime, code.handler)
  const handlerValid = isValidHandler(code.handler)

  return (
    <div className="grid gap-4">
      <Field>
        <FieldLabel>Runtime</FieldLabel>
        <Select
          items={inlineRuntimes.map((r) => ({ value: r.id, label: r.label }))}
          value={code.runtime}
          onValueChange={(next) => onRuntimeChange((next as string | null) ?? code.runtime)}
        >
          <SelectTrigger aria-label="Runtime" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {inlineRuntimes.map((r) => (
              <SelectItem key={r.id} value={r.id} label={r.label}>
                {r.label}
                <span className="text-muted-foreground">{r.id}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription>
          AWS Emulator runs Python and Node.js code itself, without Docker; other runtimes can be
          created but not invoked.
        </FieldDescription>
      </Field>
      <Field data-invalid={!handlerValid || undefined}>
        <FieldLabel htmlFor={handlerId}>Handler</FieldLabel>
        <Input
          id={handlerId}
          autoComplete="off"
          spellCheck={false}
          required
          value={code.handler}
          onValueChange={(handler) => onChange({ ...code, handler })}
          aria-invalid={!handlerValid || undefined}
        />
        <FieldDescription>
          file.function: the code below is packaged as {fileName}.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={sourceId}>Code ({fileName})</FieldLabel>
        <Textarea
          id={sourceId}
          spellCheck={false}
          className="max-h-72 min-h-40 font-mono text-xs"
          value={code.source}
          onChange={(e) => onChange({ ...code, source: e.target.value })}
        />
      </Field>
    </div>
  )
}
