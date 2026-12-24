import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useCreateStack } from "@/api/cloudformation/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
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
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"
import { CapabilityFields, coversCapabilities } from "./capability-fields"
import { CoveragePreview } from "./coverage-preview"
import {
  initialValues,
  ParameterFields,
  type ParameterValues,
  parameterList,
} from "./parameter-fields"
import { starterTemplate } from "./template"
import { TemplateEditor, useTemplateState } from "./template-editor"

/**
 * Creates a stack from a template: validate it first, fill in its parameters
 * and capabilities, see how well the release covers its resource types, then
 * create it and open it.
 */
export function CreateStackDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const template = useTemplateState(where, starterTemplate)
  const [values, setValues] = useState<ParameterValues>({})
  const [capabilities, setCapabilities] = useState<string[]>([])
  const create = useCreateStack(where)

  function onOpenChange(next: boolean) {
    if (!next && create.isPending) return
    setOpen(next)
    if (!next) {
      setName("")
      template.reset(starterTemplate)
      setValues({})
      setCapabilities([])
      create.reset()
    }
  }

  const validation = template.validation
  const required = validation?.capabilities ?? []
  const ready =
    name.trim() !== "" && validation !== undefined && coversCapabilities(required, capabilities)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!validation) return
    const stackName = name.trim()
    try {
      await create.mutateAsync({
        name: stackName,
        templateBody: template.body,
        parameters: parameterList(validation.parameters, values),
        capabilities,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Creating stack "${stackName}"`)
    onOpenChange(false)
    onCreated(stackName)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create stack
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create stack</DialogTitle>
            <DialogDescription>
              In {whereText(where)} only; nothing reaches real AWS. The template starts as one that
              creates an SQS queue and an SNS topic; validate it to fill in its parameters.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="stack-name">Stack name</FieldLabel>
            <Input
              id="stack-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
            <FieldDescription>
              Up to 128 characters: letters, numbers and hyphens, starting with a letter.
            </FieldDescription>
          </Field>
          <TemplateEditor
            id="stack-template"
            template={template}
            onValidated={(result) => {
              setValues(initialValues(result.parameters))
              setCapabilities([])
            }}
          />
          {validation && (
            <>
              {validation.description && (
                <p className="text-sm text-muted-foreground">{validation.description}</p>
              )}
              <ParameterFields
                idPrefix="stack-parameter"
                parameters={validation.parameters}
                values={values}
                onChange={setValues}
              />
              <CapabilityFields
                required={required}
                reason={validation.capabilitiesReason}
                chosen={capabilities}
                onChange={setCapabilities}
              />
              <CoveragePreview where={where} body={template.body} />
            </>
          )}
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
