import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateKmsAlias, useDeleteKmsAlias, useKmsKeyAliases } from "@/api/kms/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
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

/** A key's aliases; a customer key's can be added and removed. */
export function KeyAliases({
  instance,
  keyId,
  awsManaged,
}: {
  instance: string
  keyId: string
  /** AWS manages the key's aliases, so they can't be changed. */
  awsManaged: boolean
}) {
  const aliases = useKmsKeyAliases(instance, keyId)
  const remove = useDeleteKmsAlias(instance)

  let body: React.ReactNode
  if (aliases.isPending) {
    body = <Skeleton className="h-16" />
  } else if (aliases.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list aliases</AlertTitle>
        <AlertDescription>{errorMessage(aliases.error)}</AlertDescription>
      </Alert>
    )
  } else if (aliases.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No aliases.</p>
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Alias</TableHead>
            <TableHead>ARN</TableHead>
            {!awsManaged && (
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {aliases.data.map((a) => (
            <TableRow key={a.arn}>
              <TableCell className="font-mono text-xs">
                <span className="inline-flex items-center gap-1">
                  {a.name}
                  <CopyButton text={a.name} what={`alias ${a.name}`} />
                </span>
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground break-all">
                {a.arn}
              </TableCell>
              {!awsManaged && (
                <TableCell>
                  <ConfirmDelete
                    what={`alias ${a.name}`}
                    description="The key stays; only this name for it goes."
                    onConfirm={() => remove.mutateAsync(a.name)}
                  />
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="aliases-title" className="flex flex-col gap-3">
      <h2 id="aliases-title" className="font-heading font-medium">
        Aliases
      </h2>
      {body}
      {!awsManaged && <AddAliasForm instance={instance} keyId={keyId} />}
    </section>
  )
}

function AddAliasForm({ instance, keyId }: { instance: string; keyId: string }) {
  const [alias, setAlias] = useState("")
  const create = useCreateKmsAlias(instance, keyId)
  const name = alias.trim()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync(name)
    } catch {
      return // shown under the form
    }
    toast.success(`Added alias ${name}`)
    setAlias("")
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex max-w-md gap-2">
        <Input
          aria-label="New alias"
          autoComplete="off"
          spellCheck={false}
          placeholder="alias/app"
          value={alias}
          onValueChange={(value) => {
            setAlias(value)
            create.reset()
          }}
        />
        <Button type="submit" variant="outline" disabled={!name || create.isPending}>
          <PlusIcon data-icon="inline-start" />
          {create.isPending ? "Adding…" : "Add alias"}
        </Button>
      </div>
      {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
    </form>
  )
}
