import { CheckIcon, EyeIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import type { IamPolicy } from "@/api/iam/client"
import {
  useCreatePolicyVersion,
  useDeletePolicyVersion,
  usePolicyDocument,
  usePolicyVersions,
  useSetDefaultPolicyVersion,
} from "@/api/iam/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import { FieldError } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { policyDocumentProblem } from "./documents"
import { PolicyDocumentField, PolicyDocumentView } from "./policy-document-field"

/** AWS keeps at most this many versions of a managed policy. */
const maxVersions = 5

/** A managed policy's versions: view one, make one the default, delete one, or add one. */
export function PolicyVersions({ instance, policy }: { instance: string; policy: IamPolicy }) {
  const versions = usePolicyVersions(instance, policy.arn)
  const setDefault = useSetDefaultPolicyVersion(instance, policy.arn)
  const remove = useDeletePolicyVersion(instance, policy.arn)
  // AWS manages its own policies' versions.
  const editable = !policy.awsManaged

  async function onSetDefault(version: string) {
    try {
      await setDefault.mutateAsync(version)
    } catch (err) {
      toast.error(`Couldn't make ${version} the default`, { description: errorMessage(err) })
      return
    }
    toast.success(`Made ${version} the default version`)
  }

  let body: React.ReactNode
  if (versions.isPending) {
    body = <Skeleton className="h-16" />
  } else if (versions.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list versions</AlertTitle>
        <AlertDescription>{errorMessage(versions.error)}</AlertDescription>
      </Alert>
    )
  } else {
    body = (
      <Table aria-label="Versions">
        <TableHeader>
          <TableRow>
            <TableHead>Version</TableHead>
            <TableHead>Created</TableHead>
            <TableHead className="w-48">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {versions.data.map((v) => (
            <TableRow key={v.id}>
              <TableCell>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs">{v.id}</span>
                  {v.isDefault && <Badge>Default</Badge>}
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground tabular-nums">
                {v.created ? formatDate(v.created) : "—"}
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <ViewVersionDialog instance={instance} arn={policy.arn} version={v.id} />
                  {editable && !v.isDefault && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Set ${v.id} as default`}
                        disabled={setDefault.isPending}
                        onClick={() => onSetDefault(v.id)}
                      >
                        <CheckIcon data-icon="inline-start" />
                        Set as default
                      </Button>
                      <ConfirmDelete
                        what={`version ${v.id}`}
                        description="Only this version goes; the policy stays. This can't be undone."
                        onConfirm={() => remove.mutateAsync(v.id)}
                      />
                    </>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="versions-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="versions-title" className="font-heading font-medium">
            Versions
          </h2>
          {editable && (
            <p className="text-sm text-muted-foreground">
              AWS keeps up to {maxVersions}; delete one to add another.
            </p>
          )}
        </div>
        {editable && <NewVersionDialog instance={instance} policy={policy} />}
      </div>
      {body}
    </section>
  )
}

/** Shows one version's document. */
function ViewVersionDialog({
  instance,
  arn,
  version,
}: {
  instance: string
  arn: string
  version: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={`View version ${version}`} />}
      >
        <EyeIcon />
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Version {version}</DialogTitle>
          <DialogDescription>Its policy document.</DialogDescription>
        </DialogHeader>
        {open && <VersionDocument instance={instance} arn={arn} version={version} />}
      </DialogContent>
    </Dialog>
  )
}

/** One version's document, loaded when shown. */
export function VersionDocument({
  instance,
  arn,
  version,
}: {
  instance: string
  arn: string
  version: string
}) {
  const document = usePolicyDocument(instance, arn, version)
  if (document.isPending) {
    return <Skeleton className="h-32" />
  }
  if (document.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read version {version}</AlertTitle>
        <AlertDescription>{errorMessage(document.error)}</AlertDescription>
      </Alert>
    )
  }
  return <PolicyDocumentView document={document.data} />
}

/** Adds a version, starting from the default version's document. */
function NewVersionDialog({ instance, policy }: { instance: string; policy: IamPolicy }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" />}>
        <PlusIcon data-icon="inline-start" />
        New version
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        {/* Mounted only while open, so each opening starts from the current default. */}
        {open && (
          <NewVersionForm instance={instance} policy={policy} onDone={() => setOpen(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function NewVersionForm({
  instance,
  policy,
  onDone,
}: {
  instance: string
  policy: IamPolicy
  onDone: () => void
}) {
  const current = usePolicyDocument(instance, policy.arn, policy.defaultVersion)
  // Undefined until people edit, so the default version's document shows until then.
  const [draft, setDraft] = useState<string | undefined>(undefined)
  const [setAsDefault, setSetAsDefault] = useState(true)
  const create = useCreatePolicyVersion(instance, policy.arn)
  const document = draft ?? current.data ?? ""
  const problem = policyDocumentProblem(document)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({ document, setAsDefault })
    } catch {
      return // shown under the form; AWS refuses a sixth version
    }
    toast.success(`Added a version to policy ${policy.name}`)
    onDone()
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>New version</DialogTitle>
        <DialogDescription>
          Of policy {policy.name}, starting from its default version, {policy.defaultVersion}.
        </DialogDescription>
      </DialogHeader>
      {current.isPending ? (
        <Skeleton className="h-40" />
      ) : (
        <PolicyDocumentField
          id="new-version-document"
          label="Policy document"
          value={document}
          onChange={setDraft}
        />
      )}
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Set as default"
          checked={setAsDefault}
          onCheckedChange={setSetAsDefault}
        />
        <span>Set as default: the policy grants this version from now on</span>
      </div>
      {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
      <DialogFooter>
        <Button type="submit" disabled={problem !== undefined || create.isPending}>
          {create.isPending ? "Creating…" : "Create version"}
        </Button>
      </DialogFooter>
    </form>
  )
}
