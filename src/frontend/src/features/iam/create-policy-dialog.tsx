import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateIamPolicy } from "@/api/iam/queries"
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
import { policyDocumentProblem, starterPolicy } from "./documents"
import { PolicyDocumentField } from "./policy-document-field"

/** Creates a customer managed policy from a JSON document, then opens it. */
export function CreatePolicyDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (policy: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [document, setDocument] = useState(starterPolicy)
  const create = useCreateIamPolicy(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setDescription("")
      setDocument(starterPolicy)
      create.reset()
    }
  }

  const policy = name.trim()
  const problem = policyDocumentProblem(document)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({
        name: policy,
        description: description.trim() || undefined,
        document,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created policy ${policy}`)
    onOpenChange(false)
    onCreated(policy)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create policy
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create policy</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="policy-name">Policy name</FieldLabel>
            <Input
              id="policy-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="policy-description">Description (optional)</FieldLabel>
            <Input
              id="policy-description"
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
          </Field>
          <PolicyDocumentField
            id="policy-document"
            label="Policy document"
            description="Starts as a template that allows reading objects from any S3 bucket."
            value={document}
            onChange={setDocument}
          />
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!policy || problem !== undefined || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
