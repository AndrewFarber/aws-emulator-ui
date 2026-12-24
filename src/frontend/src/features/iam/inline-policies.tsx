import { PencilIcon, PlusIcon } from "lucide-react"
import { useState } from "react"
import type { IamPrincipal } from "@/api/iam/client"
import {
  useDeleteInlinePolicy,
  useInlinePolicies,
  useInlinePolicyDocument,
  usePutInlinePolicy,
} from "@/api/iam/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { ConfirmDelete } from "@/components/confirm-delete"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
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
import { policyDocumentProblem, starterPolicy } from "../../api/iam/policies"
import { PolicyDocumentField } from "./policy-document-field"

/** A user's or role's inline policies: add, edit or delete one. */
export function InlinePolicies({
  where,
  principal,
}: {
  where: RegionParams
  principal: IamPrincipal
}) {
  const names = useInlinePolicies(where, principal)
  const remove = useDeleteInlinePolicy(where, principal)

  let body: React.ReactNode
  if (names.isPending) {
    body = <Skeleton className="h-16" />
  } else if (names.isError) {
    body = <CallFailed error={names.error}>Couldn't list inline policies</CallFailed>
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
                  <EditInlinePolicyDialog where={where} principal={principal} policy={name} />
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
        <AddInlinePolicyDialog where={where} principal={principal} />
      </div>
      {body}
    </section>
  )
}

/** Puts a new inline policy, starting from a starter document. */
function AddInlinePolicyDialog({
  where,
  principal,
}: {
  where: RegionParams
  principal: IamPrincipal
}) {
  const [name, setName] = useState("")
  const [document, setDocument] = useState(starterPolicy)
  const put = usePutInlinePolicy(where, principal)

  const dialog = useFormDialog({
    mutation: put,
    onClose: () => {
      setName("")
      setDocument(starterPolicy)
    },
  })

  const policy = name.trim()
  const problem = policyDocumentProblem(document)

  async function save() {
    await put.mutateAsync({ policy, document })
    toast.success(`Added inline policy ${policy}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Add inline policy
        </>
      }
      triggerRender={<Button variant="outline" />}
      title="Add inline policy"
      description={
        <>
          A policy that belongs to {principal.type} {principal.name} alone.
        </>
      }
      mutation={put}
      onSubmit={save}
      submitLabel="Add"
      pendingLabel="Adding…"
      disabled={!policy || problem !== undefined}
      contentClassName="sm:max-w-xl"
    >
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
    </FormDialog>
  )
}

/** Shows an inline policy's document and replaces it. */
function EditInlinePolicyDialog({
  where,
  principal,
  policy,
}: {
  where: RegionParams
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
            where={where}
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
  where,
  principal,
  policy,
  onDone,
}: {
  where: RegionParams
  principal: IamPrincipal
  policy: string
  onDone: () => void
}) {
  const current = useInlinePolicyDocument(where, principal, policy)
  // Undefined until people edit, so the loaded document shows until then.
  const [draft, setDraft] = useState<string | undefined>(undefined)
  const put = usePutInlinePolicy(where, principal)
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
    field = <CallFailed error={current.error}>Couldn't read the policy</CallFailed>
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
