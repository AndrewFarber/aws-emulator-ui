import { PencilIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import type { IamPrincipal } from "@/api/iam/client"
import {
  useDeleteInlinePolicy,
  useInlinePolicies,
  useInlinePolicyDocument,
  usePutInlinePolicy,
} from "@/api/iam/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { policyDocumentProblem, starterPolicy } from "./documents"
import { PolicyDocumentField } from "./policy-document-field"

/** A user's or role's inline policies: add, edit or delete one. */
export function InlinePolicies({
  instance,
  principal,
}: {
  instance: string
  principal: IamPrincipal
}) {
  const names = useInlinePolicies(instance, principal)
  const remove = useDeleteInlinePolicy(instance, principal)

  let body: React.ReactNode
  if (names.isPending) {
    body = <Skeleton className="h-16" />
  } else if (names.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list inline policies</AlertTitle>
        <AlertDescription>{errorMessage(names.error)}</AlertDescription>
      </Alert>
    )
  } else if (names.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No inline policies.</p>
  } else {
    body = (
      <Table aria-label="Inline policies">
        <TableHeader>
          <TableRow>
            <TableHead>Policy</TableHead>
            <TableHead className="w-24">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {names.data.map((name) => (
            <TableRow key={name}>
              <TableCell>{name}</TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <EditInlinePolicyDialog instance={instance} principal={principal} policy={name} />
                  <ConfirmDelete
                    what={`inline policy ${name}`}
                    description={`${principal.name} loses the permissions it grants. This can't be undone.`}
                    onConfirm={() => remove.mutateAsync(name)}
                  />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="inline-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="inline-title" className="font-heading font-medium">
          Inline policies
        </h2>
        <AddInlinePolicyDialog instance={instance} principal={principal} />
      </div>
      {body}
    </section>
  )
}

/** Puts a new inline policy, starting from a starter document. */
function AddInlinePolicyDialog({
  instance,
  principal,
}: {
  instance: string
  principal: IamPrincipal
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [document, setDocument] = useState(starterPolicy)
  const put = usePutInlinePolicy(instance, principal)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setDocument(starterPolicy)
      put.reset()
    }
  }

  const policy = name.trim()
  const problem = policyDocumentProblem(document)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await put.mutateAsync({ policy, document })
    } catch {
      return // shown under the form
    }
    toast.success(`Added inline policy ${policy}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <PlusIcon data-icon="inline-start" />
        Add inline policy
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add inline policy</DialogTitle>
            <DialogDescription>
              A policy that belongs to {principal.type} {principal.name} alone.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="inline-policy-name">Policy name</FieldLabel>
            <Input
              id="inline-policy-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
          </Field>
          <PolicyDocumentField
            id="inline-policy-document"
            label="Policy document"
            value={document}
            onChange={setDocument}
          />
          {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!policy || problem !== undefined || put.isPending}>
              {put.isPending ? "Adding…" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Shows an inline policy's document and replaces it. */
function EditInlinePolicyDialog({
  instance,
  principal,
  policy,
}: {
  instance: string
  principal: IamPrincipal
  policy: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`Edit inline policy ${policy}`} />
        }
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        {/* Mounted only while open, so the document loads fresh each time. */}
        {open && (
          <EditInlinePolicyForm
            instance={instance}
            principal={principal}
            policy={policy}
            onDone={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function EditInlinePolicyForm({
  instance,
  principal,
  policy,
  onDone,
}: {
  instance: string
  principal: IamPrincipal
  policy: string
  onDone: () => void
}) {
  const current = useInlinePolicyDocument(instance, principal, policy)
  // Undefined until people edit, so the loaded document shows until then.
  const [draft, setDraft] = useState<string | undefined>(undefined)
  const put = usePutInlinePolicy(instance, principal)
  const document = draft ?? current.data ?? ""
  const problem = policyDocumentProblem(document)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await put.mutateAsync({ policy, document })
    } catch {
      return // shown under the form
    }
    toast.success(`Saved inline policy ${policy}`)
    onDone()
  }

  let field: React.ReactNode
  if (current.isPending) {
    field = <Skeleton className="h-40" />
  } else if (current.isError) {
    field = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the policy</AlertTitle>
        <AlertDescription>{errorMessage(current.error)}</AlertDescription>
      </Alert>
    )
  } else {
    field = (
      <PolicyDocumentField
        id="edit-inline-policy-document"
        label="Policy document"
        value={document}
        onChange={setDraft}
      />
    )
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Inline policy {policy}</DialogTitle>
        <DialogDescription>
          Of {principal.type} {principal.name}. Saving replaces the whole document.
        </DialogDescription>
      </DialogHeader>
      {field}
      {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
      <DialogFooter>
        <Button
          type="submit"
          disabled={!current.isSuccess || problem !== undefined || put.isPending}
        >
          {put.isPending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  )
}
