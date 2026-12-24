import { useState } from "react"
import type { CfnValidation } from "@/api/cloudformation/client"
import { useValidateTemplate } from "@/api/cloudformation/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"

/** A template being edited, and what ValidateTemplate last said about it. */
export type TemplateState = {
  body: string
  setBody: (body: string) => void
  /** The validation of the current body; undefined until it validates, or once it changes. */
  validation: CfnValidation | undefined
  /** Validates the current body; returns the result, or undefined when it's refused. */
  validate: () => Promise<CfnValidation | undefined>
  validating: boolean
  /** Why the last validation failed. */
  error: unknown
  /** Whether the body changed since it last validated. */
  stale: boolean
  reset: (body: string) => void
}

/** Keeps a template's body and its validation together: editing the body makes it stale. */
export function useTemplateState(where: RegionParams, initialBody: string): TemplateState {
  const [body, setBody] = useState(initialBody)
  // The body the last successful validation was for.
  const [validatedBody, setValidatedBody] = useState<string>()
  const mutation = useValidateTemplate(where)

  async function validate() {
    const checked = body
    try {
      const result = await mutation.mutateAsync(checked)
      setValidatedBody(checked)
      return result
    } catch {
      setValidatedBody(undefined)
      return undefined
    }
  }

  function reset(next: string) {
    setBody(next)
    setValidatedBody(undefined)
    mutation.reset()
  }

  const current = validatedBody === body
  return {
    body,
    setBody,
    validation: current ? mutation.data : undefined,
    validate,
    validating: mutation.isPending,
    error: mutation.error,
    stale: validatedBody !== undefined && !current,
    reset,
  }
}

/** The template's text, its Validate button, and what went wrong. */
export function TemplateEditor({
  id,
  template,
  onValidated,
}: {
  /** The textarea's id, for its label. */
  id: string
  template: TemplateState
  /** Called with each successful validation, to reset the fields it decides. */
  onValidated: (validation: CfnValidation) => void
}) {
  const failed = template.error !== null && template.validation === undefined

  async function runValidation() {
    const result = await template.validate()
    if (result) onValidated(result)
  }

  return (
    <>
      <Field data-invalid={failed ? true : undefined}>
        <FieldLabel htmlFor={id}>Template</FieldLabel>
        <Textarea
          id={id}
          spellCheck={false}
          className="max-h-96 min-h-48 font-mono text-xs"
          value={template.body}
          onChange={(e) => template.setBody(e.target.value)}
          aria-invalid={failed ? true : undefined}
        />
        <FieldDescription>YAML or JSON.</FieldDescription>
        {failed && <FieldError>{errorMessage(template.error)}</FieldError>}
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={template.body.trim() === "" || template.validating}
          onClick={runValidation}
        >
          {template.validating ? "Validating…" : "Validate"}
        </Button>
        {template.validation && (
          <span className="text-sm text-muted-foreground">The template is valid.</span>
        )}
        {template.stale && (
          <span className="text-sm text-muted-foreground">
            The template changed; validate it again.
          </span>
        )}
      </div>
    </>
  )
}
