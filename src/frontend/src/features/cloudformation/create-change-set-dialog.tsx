import { FilePenLineIcon } from "lucide-react"
import { useState } from "react"
import type { StackDetails } from "@/api/cloudformation/client"
import { useCreateChangeSet, useStackTemplate } from "@/api/cloudformation/queries"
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
import { CapabilityFields, coversCapabilities } from "./capability-fields"
import { CoveragePreview } from "./coverage-preview"
import {
  initialValues,
  ParameterFields,
  type ParameterValues,
  parameterList,
} from "./parameter-fields"
import { TemplateEditor, useTemplateState } from "./template-editor"

/** A change set name no other change set of the stack is likely to have. */
function newChangeSetName(): string {
  return `update-${Date.now()}`
}

/**
 * Creates a change set that would update a stack to an edited template, for
 * review before it's executed. The template starts as the stack's own.
 */
export function CreateChangeSetDialog({
  where,
  stack,
  disabled,
  onCreated,
}: {
  where: RegionParams
  stack: StackDetails
  disabled: boolean
  onCreated: (changeSet: string) => void
}) {
  const current = useStackTemplate(where, stack.name)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const template = useTemplateState(where, "")
  const [values, setValues] = useState<ParameterValues>({})
  const [capabilities, setCapabilities] = useState<string[]>([])
  const create = useCreateChangeSet(where)

  function onOpenChange(next: boolean) {
    if (!next && create.isPending) return
    setOpen(next)
    if (next) {
      setName(newChangeSetName())
      template.reset(current.data?.original ?? "")
      setValues({})
      setCapabilities(stack.capabilities)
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
    const changeSetName = name.trim()
    try {
      await create.mutateAsync({
        stack: stack.name,
        changeSetName,
        templateBody: template.body,
        parameters: parameterList(validation.parameters, values),
        capabilities,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created change set "${changeSetName}"`)
    setOpen(false)
    onCreated(changeSetName)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" disabled={disabled || current.isPending} />}>
        <FilePenLineIcon data-icon="inline-start" />
        Create change set
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create change set</DialogTitle>
            <DialogDescription>
              Edit the template of "{stack.name}", validate it, then review the changes before
              executing them. Nothing changes until the change set is executed.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="change-set-name">Change set name</FieldLabel>
            <Input
              id="change-set-name"
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
          </Field>
          <TemplateEditor
            id="change-set-template"
            template={template}
            onValidated={(result) => {
              // A NoEcho value reads back masked, so it has to be typed again.
              const readable = stack.parameters.filter(
                (p) => !result.parameters.find((r) => r.key === p.key)?.noEcho,
              )
              setValues(initialValues(result.parameters, readable))
            }}
          />
          {validation && (
            <>
              <ParameterFields
                idPrefix="change-set-parameter"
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
            <FieldDescription className="mr-auto">
              Creating it changes nothing yet.
            </FieldDescription>
            <Button type="submit" disabled={!ready || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
