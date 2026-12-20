import { KeyRoundIcon, PowerIcon, PowerOffIcon } from "lucide-react"
import { useState } from "react"

import type { NewAccessKey } from "@/api/iam/client"
import {
  useAccessKeys,
  useCreateAccessKey,
  useDeleteAccessKey,
  useUpdateAccessKey,
} from "@/api/iam/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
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
} from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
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
import { errorMessage, formatDate } from "@/lib/format"
import { exportLines, profileBlock, profileName } from "../sts/credentials"
import { useInstanceEndpoint } from "../sts/credentials-view"

/** A user's access keys: create one (its secret shown once), turn one on or off, delete one. */
export function AccessKeys({ instance, user }: { instance: string; user: string }) {
  const keys = useAccessKeys(instance, user)
  const remove = useDeleteAccessKey(instance, user)

  let body: React.ReactNode
  if (keys.isPending) {
    body = <Skeleton className="h-16" />
  } else if (keys.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list access keys</AlertTitle>
        <AlertDescription>{errorMessage(keys.error)}</AlertDescription>
      </Alert>
    )
  } else if (keys.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No access keys.</p>
  } else {
    body = (
      <Table aria-label="Access keys">
        <TableHeader>
          <TableRow>
            <TableHead>Access key ID</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Created</TableHead>
            <TableHead className="w-32">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {keys.data.map((k) => (
            <TableRow key={k.id}>
              <TableCell className="font-mono text-xs">{k.id}</TableCell>
              <TableCell>
                <Badge variant={k.status === "Active" ? "default" : "outline"}>{k.status}</Badge>
              </TableCell>
              <TableCell className="text-muted-foreground tabular-nums">
                {k.created ? formatDate(k.created) : "—"}
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <StatusButton instance={instance} user={user} keyId={k.id} status={k.status} />
                  <ConfirmDelete
                    what={`access key ${k.id}`}
                    description="Anything signing with it stops working. This can't be undone."
                    onConfirm={() => remove.mutateAsync(k.id)}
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
    <section aria-labelledby="access-keys-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="access-keys-title" className="font-heading font-medium">
          Access keys
        </h2>
        <CreateAccessKeyButton instance={instance} user={user} />
      </div>
      {body}
    </section>
  )
}

/** Makes an active key inactive, or an inactive one active again. */
function StatusButton({
  instance,
  user,
  keyId,
  status,
}: {
  instance: string
  user: string
  keyId: string
  status: string
}) {
  const update = useUpdateAccessKey(instance, user)
  const active = status === "Active"
  const next = active ? "Inactive" : "Active"

  async function onClick() {
    try {
      await update.mutateAsync({ key: keyId, status: next })
    } catch (err) {
      toast.error(`Couldn't make access key ${keyId} ${next.toLowerCase()}`, {
        description: errorMessage(err),
      })
      return
    }
    toast.success(`Made access key ${keyId} ${next.toLowerCase()}`)
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={update.isPending}
      aria-label={active ? `Deactivate access key ${keyId}` : `Activate access key ${keyId}`}
      onClick={onClick}
    >
      {active ? <PowerOffIcon data-icon="inline-start" /> : <PowerIcon data-icon="inline-start" />}
      {active ? "Deactivate" : "Activate"}
    </Button>
  )
}

/**
 * Creates an access key and shows its secret in a dialog, once. The secret
 * lives only in this component's state and is dropped when the dialog closes.
 */
function CreateAccessKeyButton({ instance, user }: { instance: string; user: string }) {
  const create = useCreateAccessKey(instance, user)
  const instanceEndpoint = useInstanceEndpoint()
  const [created, setCreated] = useState<NewAccessKey | undefined>(undefined)

  async function onCreate() {
    let key: NewAccessKey
    try {
      key = await create.mutateAsync()
    } catch (err) {
      toast.error("Couldn't create an access key", { description: errorMessage(err) })
      return
    }
    // Drop the mutation's copy, so the secret is held in one place only.
    create.reset()
    setCreated(key)
  }

  return (
    <>
      <Button variant="outline" disabled={create.isPending} onClick={onCreate}>
        <KeyRoundIcon data-icon="inline-start" />
        {create.isPending ? "Creating…" : "Create access key"}
      </Button>
      <Dialog
        open={created !== undefined}
        onOpenChange={(open) => (open ? undefined : setCreated(undefined))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Access key created</DialogTitle>
            <DialogDescription>
              Copy the secret access key now: you won't see it again. If you lose it, create another
              key and delete this one.
            </DialogDescription>
          </DialogHeader>
          {created && (
            <div className="grid gap-3">
              <Field>
                <FieldLabel htmlFor="new-access-key-id">Access key ID</FieldLabel>
                <Input
                  id="new-access-key-id"
                  readOnly
                  className="font-mono"
                  value={created.id}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-secret-access-key">Secret access key</FieldLabel>
                <Input
                  id="new-secret-access-key"
                  readOnly
                  autoComplete="off"
                  className="font-mono"
                  value={created.secret}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </Field>
              {instanceEndpoint && (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="inline-flex items-center gap-1">
                    Environment variables
                    <CopyButton
                      text={exportLines(
                        { accessKeyId: created.id, secretAccessKey: created.secret },
                        instanceEndpoint,
                      )}
                      what="environment variables"
                    />
                  </span>
                  <span className="inline-flex items-center gap-1">
                    Profile {profileName(user)}
                    <CopyButton
                      text={profileBlock(
                        { accessKeyId: created.id, secretAccessKey: created.secret },
                        instanceEndpoint,
                        profileName(user),
                      )}
                      what="profile"
                    />
                  </span>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Both point at this instance (its endpoint and CA). The emulator enforces this
                user&apos;s policies: with none, every call is refused.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setCreated(undefined)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
