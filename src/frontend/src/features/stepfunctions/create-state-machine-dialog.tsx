import { PlusIcon } from "lucide-react"
import { useState } from "react"

import {
  useCreateExecutionRole,
  useCreateStateMachine,
  useRoles,
} from "@/api/stepfunctions/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { DefinitionEditor } from "./definition-editor"
import { starterDefinition, trustsStepFunctions } from "./roles"

/**
 * Creates a state machine: its name, type, execution role and definition,
 * checked as it's typed. Only roles Step Functions may assume are offered: on
 * this release, a Task fails at once without one.
 */
export function CreateStateMachineDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [type, setType] = useState<"STANDARD" | "EXPRESS">("STANDARD")
  const [roleArn, setRoleArn] = useState("")
  const [definition, setDefinition] = useState(starterDefinition)
  const create = useCreateStateMachine(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setType("STANDARD")
      setRoleArn("")
      setDefinition(starterDefinition)
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const machine = name.trim()
    try {
      await create.mutateAsync({ name: machine, type, definition, roleArn })
    } catch {
      return // shown under the form
    }
    toast.success(`Created state machine ${machine}`)
    onOpenChange(false)
    onCreated(machine)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create state machine
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create state machine</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={create.isError || undefined}>
              <FieldLabel htmlFor="machine-name">Name</FieldLabel>
              <Input
                id="machine-name"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                required
                value={name}
                onValueChange={(value) => setName(value)}
              />
            </Field>
            <Field>
              <FieldLabel>Type</FieldLabel>
              <Select
                value={type}
                onValueChange={(next) => setType((next as "STANDARD" | "EXPRESS") ?? "STANDARD")}
              >
                <SelectTrigger aria-label="Type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="STANDARD" label="Standard">
                    Standard
                  </SelectItem>
                  <SelectItem value="EXPRESS" label="Express">
                    Express
                  </SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>
                {type === "STANDARD"
                  ? "Each execution is kept, with its history."
                  : "Run and answered at once; AWS keeps no history but logs."}
              </FieldDescription>
            </Field>
          </div>
          <RoleField instance={instance} value={roleArn} onChange={setRoleArn} />
          <DefinitionEditor
            instance={instance}
            type={type}
            value={definition}
            onChange={setDefinition}
          />
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              disabled={name.trim() === "" || roleArn === "" || create.isPending}
            >
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RoleField({
  instance,
  value,
  onChange,
}: {
  instance: string
  value: string
  onChange: (arn: string) => void
}) {
  const roles = useRoles(instance)
  const createRole = useCreateExecutionRole(instance)
  const trusting = (roles.data ?? []).filter((r) => trustsStepFunctions(r.trustPolicy))

  async function makeRole() {
    try {
      onChange(await createRole.mutateAsync())
    } catch {
      // shown under the field
    }
  }

  return (
    <Field>
      <FieldLabel>Execution role</FieldLabel>
      <div className="flex flex-wrap gap-2">
        <Select value={value || null} onValueChange={(next) => onChange((next as string) ?? "")}>
          <SelectTrigger aria-label="Execution role" className="w-80">
            <SelectValue placeholder={roles.isPending ? "Reading roles…" : "Choose a role"} />
          </SelectTrigger>
          <SelectContent>
            {trusting.map((r) => (
              <SelectItem key={r.arn} value={r.arn} label={r.name}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" disabled={createRole.isPending} onClick={makeRole}>
          {createRole.isPending ? "Creating…" : "Create a role for Step Functions"}
        </Button>
      </div>
      <FieldDescription>
        {roles.data && trusting.length === 0
          ? "No role lets states.amazonaws.com assume it yet. The new role may call any service on this instance."
          : "Roles that let states.amazonaws.com assume them. A Task calls services as this role."}
      </FieldDescription>
      {roles.isError && <FieldError>{errorMessage(roles.error)}</FieldError>}
      {createRole.isError && <FieldError>{errorMessage(createRole.error)}</FieldError>}
    </Field>
  )
}
