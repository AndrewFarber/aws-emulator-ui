import { useNavigate } from "@tanstack/react-router"
import { ShieldCheckIcon } from "lucide-react"

import { useAcmCertificates, useDeleteAcmCertificate } from "@/api/acm/queries"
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
import { errorMessage, formatDate } from "@/lib/format"
import { ImportCertificateDialog } from "./import-certificate-dialog"
import { StatusBadge, typeLabel, yesNo } from "./labels"
import { RequestCertificateDialog } from "./request-certificate-dialog"

/** Every certificate on the instance: requested, imported and private. */
export function CertificatesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openCertificate = (certificate: string) =>
    navigate({ to: "/acm/$certificate", params: { certificate } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="certificates-title">
      <PageBreadcrumb crumbs={[{ label: "ACM" }]} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="certificates-title" className="font-heading text-lg font-medium">
          Certificates
        </h1>
        {instance && (
          <div className="flex flex-wrap items-center gap-2">
            <ImportCertificateDialog instance={instance} onImported={openCertificate} />
            <RequestCertificateDialog instance={instance} onRequested={openCertificate} />
          </div>
        )}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <CertificateTable instance={instance} onOpen={openCertificate} />}
    </section>
  )
}

function CertificateTable({
  instance,
  onOpen,
}: {
  instance: string
  onOpen: (certificate: string) => void
}) {
  const certificates = useAcmCertificates(instance)
  const deleteCertificate = useDeleteAcmCertificate(instance)

  if (certificates.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (certificates.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list certificates</AlertTitle>
        <AlertDescription>{errorMessage(certificates.error)}</AlertDescription>
      </Alert>
    )
  }
  if (certificates.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ShieldCheckIcon />
          </EmptyMedia>
          <EmptyTitle>No certificates yet</EmptyTitle>
          <EmptyDescription>
            Request a certificate for a domain, or import one you already have.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Domain</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>In use</TableHead>
          <TableHead>Not after</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {certificates.data.map((c) => (
          <TableRow key={c.arn}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(c.id)}>
                {c.domain}
              </Button>
            </TableCell>
            <TableCell>
              <StatusBadge status={c.status} />
            </TableCell>
            <TableCell>{typeLabel(c.type)}</TableCell>
            <TableCell>{yesNo(c.inUse)}</TableCell>
            <TableCell>{c.notAfter ? formatDate(c.notAfter) : "—"}</TableCell>
            <TableCell>
              <ConfirmDelete
                what={`certificate for ${c.domain}`}
                description="ACM refuses while an AWS resource, such as a load balancer, uses it."
                onConfirm={() => deleteCertificate.mutateAsync(c.arn)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
