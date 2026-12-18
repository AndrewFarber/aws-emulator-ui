import { PencilIcon } from "lucide-react"
import { useState } from "react"

import { type LambdaFunction, lambdaIsSettling } from "@/api/lambda/client"
import { useUpdateFunctionConfiguration } from "@/api/lambda/queries"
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
  instance,
  fn,
}: {
  instance: string
  fn: LambdaFunction
}) {
  const [open, setOpen] = useState(false)
  const [description, setDescription] = useState("")
  const [role, setRole] = useState("")
  const [handler, setHandler] = useState("")
  const [memory, setMemory] = useState("")
  const [timeoutSeconds, setTimeoutSeconds] = useState("")
  const [environment, setEnvironment] = useState<EnvironmentRow[]>([])
  const update = useUpdateFunctionConfiguration(instance, fn.name)
  const zip = fn.packageType !== "Image"

  function onOpenChange(next: boolean) {
    // The update is waited for; keep the dialog until it's done.
    if (!next && update.isPending) return
    setOpen(next)
    if (next) {
      // Start from the function's current settings.
      setDescription(fn.description)
      setRole(fn.role)
      setHandler(fn.handler ?? "")
      setMemory(String(fn.memory))
      setTimeoutSeconds(String(fn.timeout))
      setEnvironment(environmentRows(fn.environment))
    } else {
      update.reset()
    }
  }

  const ready =
    role !== "" &&
    (!zip || isValidHandler(handler)) &&
    isWithin(memory, memoryLimits) &&
    isWithin(timeoutSeconds, timeoutLimits)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await update.mutateAsync({
        description: description.trim(),
        role,
        handler: zip ? handler.trim() : undefined,
        memory: Number(memory),
        timeout: Number(timeoutSeconds),
        environment: environmentVariables(environment),
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Updated the configuration of "${fn.name}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" disabled={lambdaIsSettling(fn)} />}>
        <PencilIcon data-icon="inline-start" />
        Edit configuration
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit configuration</DialogTitle>
            <DialogDescription>
              Changes $LATEST; published versions keep the settings they were published with.
            </DialogDescription>
          </DialogHeader>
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
          <RoleField instance={instance} value={role} onChange={setRole} />
          <MemoryTimeoutFields
            memory={memory}
            timeout={timeoutSeconds}
            onMemoryChange={setMemory}
            onTimeoutChange={setTimeoutSeconds}
          />
          <EnvironmentRows rows={environment} onChange={setEnvironment} />
          {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || update.isPending}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
