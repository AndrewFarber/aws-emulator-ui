import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateRole, useIamAccountId } from "@/api/iam/queries"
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { policyDocumentProblem, serviceTrustPolicy, trustedServices } from "./documents"
import { PolicyDocumentField } from "./policy-document-field"
import { TrustPresets } from "./trust-presets"

const defaultTrustPolicy = serviceTrustPolicy(trustedServices[0])

/** Creates a role with a trust policy, then opens it. */
export function CreateRoleDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (role: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [trustPolicy, setTrustPolicy] = useState(defaultTrustPolicy)
  const account = useIamAccountId(instance)
  const create = useCreateRole(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setDescription("")
      setTrustPolicy(defaultTrustPolicy)
      create.reset()
    }
  }

  const role = name.trim()
  const problem = policyDocumentProblem(trustPolicy)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({
        name: role,
        description: description.trim() || undefined,
        trustPolicy,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created role ${role}`)
    onOpenChange(false)
    onCreated(role)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create role
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create role</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="role-name">Role name</FieldLabel>
            <Input
              id="role-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="role-description">Description (optional)</FieldLabel>
            <Input
              id="role-description"
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
          </Field>
          <TrustPresets account={account.data} onPick={setTrustPolicy} />
          <PolicyDocumentField
            id="role-trust-policy"
            label="Trust policy"
            description="Who may assume the role. A preset above fills it in."
            value={trustPolicy}
            onChange={setTrustPolicy}
          />
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!role || problem !== undefined || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
