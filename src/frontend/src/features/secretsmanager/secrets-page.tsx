import { useNavigate } from "@tanstack/react-router"
import { KeyRoundIcon } from "lucide-react"

import { useSecrets } from "@/api/secretsmanager/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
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

/** Every secret in the instance, including those scheduled for deletion. */
export function SecretsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openSecret = (secret: string) =>
    navigate({ to: "/secretsmanager/$secret", params: { secret } })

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
      {instance && <SecretTable instance={instance} onOpen={openSecret} />}
    </section>
  )
}

function SecretTable({ instance, onOpen }: { instance: string; onOpen: (secret: string) => void }) {
  const secrets = useSecrets(instance)

  if (secrets.isPending) {
    return (
      <div className="flex flex-col gap-2">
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
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Last changed</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {secrets.data.map((s) => (
          <TableRow key={s.arn}>
            <TableCell>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="link" className="h-auto px-0" onClick={() => onOpen(s.name)}>
                  {s.name}
                </Button>
                {s.deleted && <Badge variant="destructive">Scheduled for deletion</Badge>}
              </div>
            </TableCell>
            <TableCell className="text-muted-foreground">{s.description ?? ""}</TableCell>
            <TableCell className="text-muted-foreground tabular-nums">
              {s.lastChanged ? formatDate(s.lastChanged) : "—"}
            </TableCell>
            <TableCell>
              <DeleteSecretButton
                instance={instance}
                secret={s.name}
                scheduled={s.deleted !== undefined}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
