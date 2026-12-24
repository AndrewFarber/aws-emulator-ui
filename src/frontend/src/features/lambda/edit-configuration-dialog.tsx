import { PencilIcon } from "lucide-react"
import { useState } from "react"
import { type LambdaFunction, lambdaIsSettling } from "@/api/lambda/client"
import { useUpdateFunctionConfiguration } from "@/api/lambda/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import {
  type EnvironmentRow,
  EnvironmentRows,
  environmentRows,
  environmentVariables,
} from "./environment-rows"
import { RoleField } from "./role-field"
import { isValidHandler } from "./runtimes"
import { isWithin, MemoryTimeoutFields, memoryLimits, timeoutLimits } from "./settings-fields"

/** Changes a function's description, role, handler, memory, timeout and variables. */
export function EditConfigurationDialog({
  where,
  fn,
}: {
  where: RegionParams
  fn: LambdaFunction
}) {
  const [description, setDescription] = useState("")
  const [role, setRole] = useState("")
  const [handler, setHandler] = useState("")
  const [memory, setMemory] = useState("")
  const [timeoutSeconds, setTimeoutSeconds] = useState("")
  const [environment, setEnvironment] = useState<EnvironmentRow[]>([])
  const update = useUpdateFunctionConfiguration(where, fn.name)
  const zip = fn.packageType !== "Image"

  // The update is waited for; keep the dialog until it's done.
  const dialog = useFormDialog({
    mutation: update,
    onOpen: () => {
      // Start from the function's current settings.
      setDescription(fn.description)
      setRole(fn.role)
      setHandler(fn.handler ?? "")
      setMemory(String(fn.memory))
      setTimeoutSeconds(String(fn.timeout))
      setEnvironment(environmentRows(fn.environment))
    },
    holdWhilePending: true,
  })

  const ready =
    role !== "" &&
    (!zip || isValidHandler(handler)) &&
    isWithin(memory, memoryLimits) &&
    isWithin(timeoutSeconds, timeoutLimits)

  async function save() {
    await update.mutateAsync({
      description: description.trim(),
      role,
      handler: zip ? handler.trim() : undefined,
      memory: Number(memory),
      timeout: Number(timeoutSeconds),
      environment: environmentVariables(environment),
    })
    toast.success(`Updated the configuration of "${fn.name}"`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PencilIcon data-icon="inline-start" />
          Edit configuration
        </>
      }
      triggerRender={<Button variant="outline" disabled={lambdaIsSettling(fn)} />}
      title="Edit configuration"
      description="Changes $LATEST; published versions keep the settings they were published with."
      mutation={update}
      onSubmit={save}
      submitLabel="Save"
      pendingLabel="Saving…"
      disabled={!ready}
      contentClassName="max-h-[90vh] overflow-y-auto sm:max-w-xl"
    >
      <Field>
        <FieldLabel htmlFor="function-description">Description</FieldLabel>
        <Input
          id="function-description"
          autoComplete="off"
          value={description}
          onValueChange={(value) => setDescription(value)}
        />
      </Field>
      {zip && (
        <Field data-invalid={!isValidHandler(handler) || undefined}>
          <FieldLabel htmlFor="function-handler">Handler</FieldLabel>
          <Input
            id="function-handler"
            autoComplete="off"
            spellCheck={false}
            value={handler}
            onValueChange={(value) => setHandler(value)}
            aria-invalid={!isValidHandler(handler) || undefined}
          />
          <FieldDescription>file.function, naming a file in the package.</FieldDescription>
        </Field>
      )}
      <RoleField where={where} value={role} onChange={setRole} />
      <MemoryTimeoutFields
        memory={memory}
        timeout={timeoutSeconds}
        onMemoryChange={setMemory}
        onTimeoutChange={setTimeoutSeconds}
      />
      <EnvironmentRows rows={environment} onChange={setEnvironment} />
    </FormDialog>
  )
}
