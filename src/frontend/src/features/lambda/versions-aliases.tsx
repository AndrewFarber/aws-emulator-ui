import { PlusIcon, TagIcon } from "lucide-react"
import { useState } from "react"

import type { LambdaVersion } from "@/api/lambda/client"
import {
  useCreateFunctionAlias,
  useDeleteFunctionAlias,
  useFunctionAliases,
  useFunctionVersions,
  usePublishFunctionVersion,
} from "@/api/lambda/queries"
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
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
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

/** A function's versions (publish one) and aliases (create or delete one). */
export function VersionsAndAliases({ instance, name }: { instance: string; name: string }) {
  const versions = useFunctionVersions(instance, name)

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="versions-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="versions-title" className="font-heading font-medium">
            Versions
          </h3>
          <PublishVersionForm instance={instance} name={name} />
        </div>
        {versions.isPending && <Skeleton className="h-16" />}
        {versions.isError && (
          <Alert variant="destructive">
            <AlertTitle>Couldn't list versions</AlertTitle>
            <AlertDescription>{errorMessage(versions.error)}</AlertDescription>
          </Alert>
        )}
        {versions.data && <VersionTable versions={versions.data} />}
      </section>
      <Aliases instance={instance} name={name} versions={versions.data ?? []} />
    </div>
  )
}

function VersionTable({ versions }: { versions: LambdaVersion[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Version</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Last modified</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {versions.map((v) => (
          <TableRow key={v.arn}>
            <TableCell className="font-mono text-xs">{v.version}</TableCell>
            <TableCell>{v.description || "—"}</TableCell>
            <TableCell className="text-muted-foreground">
              {v.lastModified ? formatDate(v.lastModified) : "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Publishes $LATEST as a new version, with an optional description. */
function PublishVersionForm({ instance, name }: { instance: string; name: string }) {
  const [description, setDescription] = useState("")
  const publish = usePublishFunctionVersion(instance, name)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let version: string
    try {
      version = await publish.mutateAsync(description.trim())
    } catch (err) {
      toast.error("Couldn't publish a version", { description: errorMessage(err) })
      return
    }
    toast.success(`Published version ${version}`)
    setDescription("")
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <Input
        aria-label="New version description"
        placeholder="Description (optional)"
        autoComplete="off"
        className="w-56"
        value={description}
        onValueChange={(value) => setDescription(value)}
      />
      <Button type="submit" variant="outline" disabled={publish.isPending}>
        <PlusIcon data-icon="inline-start" />
        {publish.isPending ? "Publishing…" : "Publish version"}
      </Button>
    </form>
  )
}

function Aliases({
  instance,
  name,
  versions,
}: {
  instance: string
  name: string
  versions: LambdaVersion[]
}) {
  const aliases = useFunctionAliases(instance, name)
  const deleteAlias = useDeleteFunctionAlias(instance, name)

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
    body = (
      <p className="text-sm text-muted-foreground">
        No aliases. An alias is a name, such as live, that points at one version.
      </p>
    )
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Alias</TableHead>
            <TableHead>Version</TableHead>
            <TableHead>Description</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {aliases.data.map((a) => (
            <TableRow key={a.arn}>
              <TableCell>{a.name}</TableCell>
              <TableCell className="font-mono text-xs">{a.version}</TableCell>
              <TableCell>{a.description || "—"}</TableCell>
              <TableCell>
                <ConfirmDelete
                  what={`alias "${a.name}"`}
                  description="The version it points at stays."
                  onConfirm={() => deleteAlias.mutateAsync(a.name)}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="aliases-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="aliases-title" className="font-heading font-medium">
          Aliases
        </h3>
        <CreateAliasDialog instance={instance} name={name} versions={versions} />
      </div>
      {body}
    </section>
  )
}

/** Creates an alias pointing at one version. */
function CreateAliasDialog({
  instance,
  name,
  versions,
}: {
  instance: string
  name: string
  versions: LambdaVersion[]
}) {
  const [open, setOpen] = useState(false)
  const [alias, setAlias] = useState("")
  const [version, setVersion] = useState("")
  const [description, setDescription] = useState("")
  const create = useCreateFunctionAlias(instance, name)
  // Newest first, so the version just published is at the top.
  const choices = [...versions].reverse()

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setVersion(choices[0]?.version ?? "")
    } else {
      setAlias("")
      setDescription("")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const aliasName = alias.trim()
    try {
      await create.mutateAsync({ name: aliasName, version, description: description.trim() })
    } catch {
      return // shown under the form
    }
    toast.success(`Created alias "${aliasName}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <TagIcon data-icon="inline-start" />
        Create alias
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create alias</DialogTitle>
            <DialogDescription>A name that points at one version of {name}.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="alias-name">Alias name</FieldLabel>
            <Input
              id="alias-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="live"
              value={alias}
              onValueChange={(value) => setAlias(value)}
            />
            <FieldDescription>
              Letters, numbers, hyphens and underscores; not a number.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Version</FieldLabel>
            <Select
              value={version}
              onValueChange={(next) => setVersion((next as string | null) ?? "")}
            >
              <SelectTrigger aria-label="Alias version" className="w-full">
                <SelectValue placeholder="Pick a version" />
              </SelectTrigger>
              <SelectContent>
                {choices.map((v) => (
                  <SelectItem key={v.version} value={v.version} label={v.version}>
                    {v.version}
                    {v.description && (
                      <span className="text-muted-foreground">{v.description}</span>
                    )}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="alias-description">Description (optional)</FieldLabel>
            <Input
              id="alias-description"
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!alias.trim() || !version || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
