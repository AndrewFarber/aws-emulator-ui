import { useNavigate, useSearch } from "@tanstack/react-router"
import { KeyRoundIcon } from "lucide-react"
import { useState } from "react"

import type { Secret } from "@/api/secretsmanager/client"
import { useSecrets } from "@/api/secretsmanager/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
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
import { errorMessage, formatDate } from "@/lib/format"
import { CreateSecretDialog } from "./create-secret-dialog"
import { DeleteSecretButton } from "./delete-secret-button"
import { shownSecrets } from "./list"
import { RestoreSecretButton } from "./restore-secret-button"

/**
 * Every secret in the instance, those scheduled for deletion included unless
 * hidden, searched by words in their names, descriptions and tags. The
 * search (?q=) and the hiding (?scheduled=hide) survive a reload.
 */
export function SecretsPage() {
  const instance = useHealthyInstance()
  const search = useSearch({ from: "/secretsmanager" })
  const navigate = useNavigate()
  const openSecret = (secret: string) =>
    navigate({ to: "/secretsmanager/$secret", params: { secret } })
  const setSearch = (q: string, showScheduled: boolean) =>
    navigate({
      to: "/secretsmanager",
      search: { ...(q ? { q } : {}), ...(showScheduled ? {} : { scheduled: "hide" as const }) },
      replace: true,
    })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="secrets-title">
      <PageBreadcrumb crumbs={[{ label: "Secrets Manager" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="secrets-title" className="font-heading text-lg font-medium">
          Secrets
        </h1>
        {instance && <CreateSecretDialog instance={instance} onCreated={openSecret} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && (
        <SecretTable
          instance={instance}
          query={search.q ?? ""}
          showScheduled={search.scheduled !== "hide"}
          onSearch={setSearch}
          onOpen={openSecret}
        />
      )}
    </section>
  )
}

function SecretTable({
  instance,
  query,
  showScheduled,
  onSearch,
  onOpen,
}: {
  instance: string
  query: string
  showScheduled: boolean
  onSearch: (query: string, showScheduled: boolean) => void
  onOpen: (secret: string) => void
}) {
  const secrets = useSecrets(instance)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  // Typed here and kept in the address as well, so the box never waits on navigation.
  const [typed, setTyped] = useState(query)

  const toolbar = (
    <div className="flex flex-wrap items-center gap-4">
      <Input
        aria-label="Search secrets"
        placeholder="Search names, descriptions and tags, e.g. dev db"
        autoComplete="off"
        spellCheck={false}
        className="max-w-sm"
        value={typed}
        onValueChange={(value) => {
          setTyped(value)
          onSearch(value, showScheduled)
        }}
      />
      <span className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Show secrets scheduled for deletion"
          checked={showScheduled}
          onCheckedChange={(on) => onSearch(typed, on)}
        />
        <span>Show secrets scheduled for deletion</span>
      </span>
    </div>
  )

  if (secrets.isPending) {
    return (
      <div className="flex flex-col gap-3">
        {toolbar}
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (secrets.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list secrets</AlertTitle>
        <AlertDescription>{errorMessage(secrets.error)}</AlertDescription>
      </Alert>
    )
  }
  if (secrets.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <KeyRoundIcon />
          </EmptyMedia>
          <EmptyTitle>No secrets yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const shown = shownSecrets(secrets.data, typed, showScheduled)
  // Only secrets still listed, and shown, can be picked; others drop out.
  const pickedSecrets = shown.filter((s) => picked.has(s.name))
  const toggle = (name: string, on: boolean) => {
    const next = new Set(picked)
    if (on) next.add(name)
    else next.delete(name)
    setPicked(next)
  }
  let allPicked: boolean | "indeterminate" = "indeterminate"
  if (pickedSecrets.length === 0) allPicked = false
  else if (pickedSecrets.length === shown.length) allPicked = true

  return (
    <div className="flex flex-col gap-3">
      {toolbar}
      {pickedSecrets.length > 0 && (
        <div>
          <DeleteSecretButton
            instance={instance}
            secrets={pickedSecrets.map((s) => ({
              name: s.name,
              scheduled: s.deleted !== undefined,
            }))}
            variant="count"
            onDeleted={() => setPicked(new Set())}
          />
        </div>
      )}
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No secret matches{typed ? ` "${typed}"` : ""}
          {showScheduled ? "." : ", leaving out those scheduled for deletion."}
        </p>
      ) : (
        <Table aria-label="Secrets">
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <Checkbox
                  aria-label="Pick all"
                  checked={allPicked}
                  onCheckedChange={(on) =>
                    setPicked(new Set(on === true ? shown.map((s) => s.name) : []))
                  }
                />
              </TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Tags</TableHead>
              <TableHead>Managed by</TableHead>
              <TableHead>Rotation</TableHead>
              <TableHead>Last changed</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((s) => (
              <SecretRow
                key={s.arn}
                instance={instance}
                secret={s}
                picked={picked.has(s.name)}
                onPick={(on) => toggle(s.name, on)}
                onOpen={onOpen}
              />
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

function SecretRow({
  instance,
  secret,
  picked,
  onPick,
  onOpen,
}: {
  instance: string
  secret: Secret
  picked: boolean
  onPick: (on: boolean) => void
  onOpen: (secret: string) => void
}) {
  const scheduled = secret.deleted !== undefined
  const [firstTag, ...moreTags] = secret.tags
  return (
    <TableRow>
      <TableCell>
        <Checkbox
          aria-label={`Pick ${secret.name}`}
          checked={picked}
          onCheckedChange={(on) => onPick(on === true)}
        />
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="link" className="h-auto px-0" onClick={() => onOpen(secret.name)}>
            {secret.name}
          </Button>
          {scheduled && <Badge variant="destructive">Scheduled for deletion</Badge>}
        </div>
      </TableCell>
      <TableCell className="text-muted-foreground">{secret.description ?? ""}</TableCell>
      <TableCell
        className="font-mono text-xs"
        title={secret.tags.map((t) => `${t.key}=${t.value}`).join("\n")}
      >
        {firstTag ? `${firstTag.key}=${firstTag.value}` : "—"}
        {moreTags.length > 0 && <span className="text-muted-foreground"> +{moreTags.length}</span>}
      </TableCell>
      <TableCell className="text-muted-foreground">{secret.owningService ?? "—"}</TableCell>
      <TableCell className="text-muted-foreground">
        {secret.rotationEnabled ? "On" : "Off"}
      </TableCell>
      <TableCell className="text-muted-foreground tabular-nums">
        {secret.lastChanged ? formatDate(secret.lastChanged) : "—"}
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {scheduled && <RestoreSecretButton instance={instance} secret={secret.name} />}
          <DeleteSecretButton instance={instance} secrets={[{ name: secret.name, scheduled }]} />
        </div>
      </TableCell>
    </TableRow>
  )
}
