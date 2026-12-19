import { useNavigate } from "@tanstack/react-router"
import { ShieldCheckIcon } from "lucide-react"
import { useId, useState } from "react"

import { useAcmCertificates, useDeleteAcmCertificate } from "@/api/acm/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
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
import { errorMessage, formatDate } from "@/lib/format"
import { certificateMatches, isLeftover } from "./acm-data"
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

/** The statuses the filter offers, as ACM names them. */
const statuses = [
  "PENDING_VALIDATION",
  "ISSUED",
  "INACTIVE",
  "EXPIRED",
  "VALIDATION_TIMED_OUT",
  "REVOKED",
  "FAILED",
] as const

function CertificateTable({
  instance,
  onOpen,
}: {
  instance: string
  onOpen: (certificate: string) => void
}) {
  const certificates = useAcmCertificates(instance)
  const deleteCertificate = useDeleteAcmCertificate(instance)
  const [filter, setFilter] = useState("")
  const [status, setStatus] = useState("any")
  const [picked, setPicked] = useState<string[]>([])
  const filterId = useId()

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
  const shown = certificates.data.filter((c) =>
    certificateMatches(c, filter, status === "any" ? "" : status),
  )
  const leftovers = certificates.data.filter(isLeftover)
  const chosen = certificates.data.filter((c) => picked.includes(c.arn))

  /** Deletes each certificate in turn; one that fails stops the rest, and says which. */
  async function deleteAll(arns: string[]) {
    for (const arn of arns) {
      await deleteCertificate.mutateAsync(arn)
    }
    setPicked([])
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Field className="max-w-xs">
          <FieldLabel htmlFor={filterId} className="sr-only">
            Filter certificates
          </FieldLabel>
          <Input
            id={filterId}
            type="search"
            placeholder="Filter by domain"
            value={filter}
            onValueChange={(next) => setFilter(next)}
          />
        </Field>
        <Select
          value={status}
          onValueChange={(next) => setStatus((next as string | null) ?? "any")}
        >
          <SelectTrigger aria-label="Status" className="w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any" label="Any status">
              Any status
            </SelectItem>
            {statuses.map((s) => (
              <SelectItem key={s} value={s} label={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex flex-wrap gap-2">
          {leftovers.length > 0 && (
            <ConfirmButton
              trigger={<Button variant="outline" />}
              title={`Delete ${leftovers.length} failed or timed-out requests?`}
              description="They will never be issued. This can't be undone."
              confirmLabel="Delete"
              agentConfirm={`Permanently deletes ${leftovers.length} certificate requests`}
              done={`Deleted ${leftovers.length} requests`}
              failed="Couldn't delete every request"
              onConfirm={() => deleteAll(leftovers.map((c) => c.arn))}
            >
              Delete failed and timed out
            </ConfirmButton>
          )}
          {chosen.length > 0 && (
            <ConfirmButton
              trigger={<Button variant="outline" />}
              title={`Delete ${chosen.length} certificates?`}
              description="ACM refuses one an AWS resource uses; the rest go. This can't be undone."
              confirmLabel="Delete"
              agentConfirm={`Permanently deletes ${chosen.length} certificates`}
              done={`Deleted ${chosen.length} certificates`}
              failed="Couldn't delete every certificate"
              onConfirm={() => deleteAll(chosen.map((c) => c.arn))}
            >
              Delete selected
            </ConfirmButton>
          )}
        </div>
      </div>
      <Table aria-labelledby="certificates-title">
        <TableHeader>
          <TableRow>
            <TableHead className="w-8">
              <span className="sr-only">Pick</span>
            </TableHead>
            <TableHead>Domain</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Key algorithm</TableHead>
            <TableHead>In use</TableHead>
            <TableHead>Not after</TableHead>
            <TableHead className="w-20">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((c) => (
            <TableRow key={c.arn}>
              <TableCell>
                <Checkbox
                  aria-label={`Pick the certificate for ${c.domain}`}
                  checked={picked.includes(c.arn)}
                  onCheckedChange={(on) =>
                    setPicked((list) =>
                      on === true ? [...list, c.arn] : list.filter((arn) => arn !== c.arn),
                    )
                  }
                />
              </TableCell>
              <TableCell>
                <Button variant="link" className="h-auto px-0" onClick={() => onOpen(c.id)}>
                  {c.domain}
                </Button>
              </TableCell>
              <TableCell>
                <StatusBadge status={c.status} />
              </TableCell>
              <TableCell>{typeLabel(c.type)}</TableCell>
              <TableCell className="font-mono text-xs">{c.keyAlgorithm ?? "—"}</TableCell>
              <TableCell>{yesNo(c.inUse)}</TableCell>
              <TableCell>{c.notAfter ? formatDate(c.notAfter) : "—"}</TableCell>
              <TableCell>
                <div className="flex justify-end">
                  <CopyButton text={c.arn} what={`ARN of the certificate for ${c.domain}`} />
                  <ConfirmDelete
                    what={`certificate for ${c.domain}`}
                    description="ACM refuses while an AWS resource, such as a load balancer, uses it."
                    onConfirm={() => deleteCertificate.mutateAsync(c.arn)}
                  />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  )
}
