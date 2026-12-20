import { useNavigate } from "@tanstack/react-router"
import { MailIcon } from "lucide-react"

import { useDeleteSesIdentity, useSesIdentities } from "@/api/ses/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { errorMessage } from "@/lib/format"
import { CreateIdentityDialog } from "./create-identity-dialog"
import { identityTypeLabel, VerificationBadge, yesNo } from "./labels"

/** Every email identity on the instance: the addresses and domains SES may send from. */
export function IdentitiesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openIdentity = (identity: string) =>
    navigate({ to: "/ses/identities/$identity", params: { identity } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="identities-title">
      <PageBreadcrumb crumbs={[{ label: "SES" }, { label: "Identities" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="identities-title" className="font-heading text-lg font-medium">
          Email identities
        </h1>
        {instance && <CreateIdentityDialog instance={instance} onCreated={openIdentity} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <IdentityTable instance={instance} onOpen={openIdentity} />}
    </section>
  )
}

function IdentityTable({
  instance,
  onOpen,
}: {
  instance: string
  onOpen: (identity: string) => void
}) {
  const identities = useSesIdentities(instance)
  const deleteIdentity = useDeleteSesIdentity(instance)

  if (identities.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (identities.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list identities</AlertTitle>
        <AlertDescription>{errorMessage(identities.error)}</AlertDescription>
      </Alert>
    )
  }
  if (identities.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MailIcon />
          </EmptyMedia>
          <EmptyTitle>No identities yet</EmptyTitle>
          <EmptyDescription>
            Create an email address or a domain here to send email from it.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Identity</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Verification</TableHead>
          <TableHead>Sending enabled</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {identities.data.map((i) => (
          <TableRow key={i.name}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(i.name)}>
                {i.name}
              </Button>
            </TableCell>
            <TableCell>{identityTypeLabel(i.type)}</TableCell>
            <TableCell>
              <VerificationBadge status={i.verificationStatus} />
            </TableCell>
            <TableCell>{yesNo(i.sendingEnabled)}</TableCell>
            <TableCell>
              <ConfirmDelete
                what={`identity "${i.name}"`}
                description="SES stops accepting email from it."
                onConfirm={() => deleteIdentity.mutateAsync(i.name)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
