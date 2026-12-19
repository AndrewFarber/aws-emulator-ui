import { useNavigate } from "@tanstack/react-router"
import { KeySquareIcon } from "lucide-react"
import { useId, useState } from "react"

import { useKmsKeys } from "@/api/kms/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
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
import { CreateKeyDialog } from "./create-key-dialog"
import { KeyStateBadge, usageLabel } from "./key-labels"
import { keyMatches } from "./kms-data"

/** Every KMS key in the instance, with its aliases and state. */
export function KeysPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openKey = (key: string) => navigate({ to: "/kms/keys/$key", params: { key } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="keys-title">
      <PageBreadcrumb crumbs={[{ label: "KMS" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="keys-title" className="font-heading text-lg font-medium">
          KMS keys
        </h1>
        {instance && <CreateKeyDialog instance={instance} onCreated={openKey} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <KeyTable instance={instance} onOpen={openKey} />}
    </section>
  )
}

function KeyTable({ instance, onOpen }: { instance: string; onOpen: (key: string) => void }) {
  const keys = useKmsKeys(instance)
  const [filter, setFilter] = useState("")
  const [showPending, setShowPending] = useState(false)
  const filterId = useId()

  if (keys.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (keys.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list keys</AlertTitle>
        <AlertDescription>{errorMessage(keys.error)}</AlertDescription>
      </Alert>
    )
  }
  if (keys.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <KeySquareIcon />
          </EmptyMedia>
          <EmptyTitle>No keys yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const pending = keys.data.filter((k) => k.state === "PendingDeletion").length
  const shown = keys.data.filter(
    (k) => keyMatches(k, filter) && (showPending || k.state !== "PendingDeletion"),
  )
  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <Field className="max-w-sm">
          <FieldLabel htmlFor={filterId} className="sr-only">
            Filter keys
          </FieldLabel>
          <Input
            id={filterId}
            type="search"
            placeholder="Filter by alias, ID or description"
            value={filter}
            onValueChange={(next) => setFilter(next)}
          />
        </Field>
        {pending > 0 && (
          <Label>
            <Switch checked={showPending} onCheckedChange={setShowPending} />
            Show {pending} pending deletion
          </Label>
        )}
      </div>
      <Table aria-labelledby="keys-title">
        <TableHeader>
          <TableRow>
            <TableHead>Key</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Key spec</TableHead>
            <TableHead>Usage</TableHead>
            <TableHead>State</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((k) => (
            <TableRow key={k.arn}>
              <TableCell>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="link" className="h-auto px-0" onClick={() => onOpen(k.id)}>
                    {k.aliases[0] ?? k.id}
                  </Button>
                  {k.aliases.length > 1 && (
                    <span className="text-xs text-muted-foreground">
                      +{k.aliases.length - 1} more
                    </span>
                  )}
                  {k.awsManaged && <Badge variant="outline">AWS managed</Badge>}
                </div>
                {k.aliases.length > 0 && (
                  <p className="font-mono text-xs text-muted-foreground">{k.id}</p>
                )}
              </TableCell>
              <TableCell className="max-w-56 truncate text-muted-foreground">
                {k.description ?? "—"}
              </TableCell>
              <TableCell className="font-mono text-xs">{k.spec}</TableCell>
              <TableCell className="text-muted-foreground">{usageLabel(k.usage)}</TableCell>
              <TableCell>
                <KeyStateBadge state={k.state} />
              </TableCell>
              <TableCell className="text-muted-foreground tabular-nums">
                {k.created ? formatDate(k.created) : "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  )
}
