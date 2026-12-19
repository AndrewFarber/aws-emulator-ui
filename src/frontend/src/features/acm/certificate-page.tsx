import { useNavigate, useParams } from "@tanstack/react-router"
import { RefreshCwIcon, Trash2Icon, UploadIcon } from "lucide-react"

import type { AcmCertificateDetails } from "@/api/acm/client"
import {
  useAcmCertificate,
  useAcmCertificatePem,
  useDeleteAcmCertificate,
  usePublishAcmValidationRecords,
  useRenewAcmCertificate,
} from "@/api/acm/queries"
import { EngineError } from "@/api/client"
import { useHostedZones } from "@/api/route53/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { inUseLink, zonesToCreate } from "./acm-data"
import { CertificateTags } from "./certificate-tags"
import { ExportCertificateDialog } from "./export-dialog"
import { ImportCertificateDialog } from "./import-certificate-dialog"
import { StatusBadge, typeLabel, yesNo } from "./labels"

/** One certificate: its details, DNS validation, PEM text and tags. */
export function CertificatePage() {
  const instance = useHealthyInstance()
  const { certificate } = useParams({ from: "/acm/$certificate" })
  const navigate = useNavigate()
  const openCertificates = () => navigate({ to: "/acm" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="certificate-title">
      <PageBreadcrumb
        crumbs={[{ label: "ACM", onOpen: openCertificates }, { label: certificate }]}
      />
      {instance ? (
        <CertificateView instance={instance} id={certificate} onDeleted={openCertificates} />
      ) : (
        <h1 id="certificate-title" className="font-heading text-lg font-medium">
          {certificate}
        </h1>
      )}
    </section>
  )
}

function CertificateView({
  instance,
  id,
  onDeleted,
}: {
  instance: string
  id: string
  onDeleted: () => void
}) {
  const details = useAcmCertificate(instance, id)
  const deleteCertificate = useDeleteAcmCertificate(instance)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open certificate {id}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const c = details.data

  async function remove() {
    await deleteCertificate.mutateAsync(c.arn)
    onDeleted()
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="certificate-title" className="font-heading text-lg font-medium break-all">
            {c.domain}
          </h1>
          <Badge variant="outline">{typeLabel(c.type)}</Badge>
          <StatusBadge status={c.status} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {c.exportable && c.status === "ISSUED" && (
            <ExportCertificateDialog instance={instance} certificate={c} />
          )}
          {c.type === "IMPORTED" && (
            <ImportCertificateDialog
              instance={instance}
              reimportArn={c.arn}
              onImported={() => {}}
            />
          )}
          {/* AWS renews public and imported certificates only on its own, or not at all. */}
          {c.type === "PRIVATE" && <RenewButton instance={instance} certificate={c} />}
          <ConfirmButton
            trigger={<Button variant="outline" />}
            title={`Delete the certificate for ${c.domain}?`}
            description="ACM refuses while an AWS resource, such as a load balancer, uses it. This can't be undone."
            confirmLabel="Delete"
            agentConfirm={`Permanently deletes the certificate for ${c.domain}`}
            done={`Deleted the certificate for ${c.domain}`}
            failed={`Couldn't delete the certificate for ${c.domain}`}
            onConfirm={remove}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete certificate
          </ConfirmButton>
        </div>
      </div>
      {c.status === "FAILED" && (
        <Alert variant="destructive">
          <AlertTitle>The request failed</AlertTitle>
          <AlertDescription>
            Reason: {c.failureReason ?? "none given"}. The emulator fails a request at once when a
            name under example.com (or another reserved name) has no public Route 53 hosted zone on
            this instance. Create the zone, then request a new certificate.
          </AlertDescription>
        </Alert>
      )}
      <ValidationNote instance={instance} certificate={c} />
      <Details certificate={c} />
      <ValidationRecords certificate={c} />
      {c.status === "ISSUED" && <CertificatePem instance={instance} certificate={c} />}
      <CertificateTags instance={instance} id={c.id} arn={c.arn} />
    </div>
  )
}

/** Renews a private certificate, which only its owner can ask for. */
function RenewButton({
  instance,
  certificate,
}: {
  instance: string
  certificate: AcmCertificateDetails
}) {
  const renew = useRenewAcmCertificate(instance, certificate.id)

  async function renewNow() {
    try {
      await renew.mutateAsync(certificate.arn)
    } catch (err) {
      toast.error(`Couldn't renew the certificate for ${certificate.domain}`, {
        description: errorMessage(err),
      })
      return
    }
    toast.success(`Renewing the certificate for ${certificate.domain}`)
  }

  return (
    <Button variant="outline" disabled={renew.isPending} onClick={renewNow}>
      <RefreshCwIcon data-icon="inline-start" />
      {renew.isPending ? "Renewing…" : "Renew"}
    </Button>
  )
}

/** The validations done by DNS records; none for an imported or private certificate. */
function dnsRecords(certificate: AcmCertificateDetails) {
  return certificate.validations.filter((v) => v.method === "DNS" && v.record !== undefined)
}

/** What the emulator needs before it issues the certificate. */
function ValidationNote({
  instance,
  certificate,
}: {
  instance: string
  certificate: AcmCertificateDetails
}) {
  const publish = usePublishAcmValidationRecords(instance)
  const zones = useHostedZones(instance)
  const missing = zones.data
    ? zonesToCreate(
        dnsRecords(certificate).flatMap((v) =>
          v.record ? [{ domain: v.domain, record: v.record }] : [],
        ),
        zones.data,
      )
    : []

  if (certificate.status !== "PENDING_VALIDATION" || dnsRecords(certificate).length === 0) {
    return null
  }

  async function publishRecords(createZones: boolean) {
    try {
      const used = await publish.mutateAsync({ certificate, createZones })
      toast.success(`Added the validation records to hosted zone ${used.join(", ")}`)
    } catch {
      return // shown in the note
    }
  }

  return (
    <Alert>
      <AlertTitle>Waiting for the validation records</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <p>
          The emulator issues the certificate about three seconds after every CNAME record below
          appears in the public Route 53 hosted zone on this instance that answers for its name. For
          a name under example.com or another reserved name, the hosted zone is enough; for any
          other domain, the domain must also be registered with Route 53 Domains on this instance.
          In AWS, ACM looks the records up in public DNS, which can take minutes, and gives up after
          72 hours.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={publish.isPending}
          onClick={() => void publishRecords(missing.length > 0)}
        >
          <UploadIcon data-icon="inline-start" />
          {publish.isPending
            ? "Adding…"
            : missing.length > 0
              ? `Create zone${missing.length > 1 ? "s" : ""} ${missing.join(", ")} and add the records`
              : "Add the records to Route 53"}
        </Button>
        {publish.isError && <p className="text-destructive">{errorMessage(publish.error)}</p>}
      </AlertDescription>
    </Alert>
  )
}

/** A time, or a dash when there isn't one. */
function dateOrDash(iso: string | undefined): string {
  return iso ? formatDate(iso) : "—"
}

function Details({ certificate: c }: { certificate: AcmCertificateDetails }) {
  const rows = [
    {
      label: "ARN",
      value: (
        <span className="inline-flex items-center gap-1">
          <span className="font-mono text-xs break-all">{c.arn}</span>
          <CopyButton text={c.arn} what="certificate's ARN" />
        </span>
      ),
    },
    {
      label: "ID",
      value: (
        <span className="inline-flex items-center gap-1">
          <span className="font-mono text-xs">{c.id}</span>
          <CopyButton text={c.id} what="certificate's ID" />
        </span>
      ),
    },
    { label: "Status", value: <StatusBadge status={c.status} /> },
    { label: "Type", value: typeLabel(c.type) },
    { label: "Domain name", value: c.domain },
    { label: "Additional names", value: c.alternativeNames.join(", ") || "—" },
    { label: "Key algorithm", value: c.keyAlgorithm || "—" },
    { label: "Subject", value: c.subject ?? "—" },
    { label: "Signature algorithm", value: c.signatureAlgorithm ?? "—" },
    { label: "Key usages", value: c.keyUsages.join(", ") || "—" },
    { label: "Extended key usages", value: c.extendedKeyUsages.join(", ") || "—" },
    { label: "Export", value: c.exportable ? "Allowed" : "Not allowed" },
    { label: "Issuer", value: c.issuer || "—" },
    { label: "Serial number", value: <span className="font-mono text-xs">{c.serial ?? "—"}</span> },
    { label: "Not before", value: dateOrDash(c.notBefore) },
    { label: "Not after", value: dateOrDash(c.notAfter) },
    { label: c.imported ? "Imported" : "Requested", value: dateOrDash(c.imported ?? c.created) },
    { label: "Renewal eligibility", value: c.renewalEligibility || "—" },
    { label: "In use", value: yesNo(c.inUse) },
  ]
  return (
    <section aria-labelledby="details-title" className="flex flex-col gap-3">
      <h2 id="details-title" className="font-heading font-medium">
        Details
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
        <dt className="text-muted-foreground">In use by</dt>
        <dd className="min-w-0 break-words">
          {c.inUseBy.length === 0 ? (
            "Nothing"
          ) : (
            <ul className="font-mono text-xs">
              {c.inUseBy.map((arn) => (
                <li key={arn}>
                  <InUseBy arn={arn} />
                </li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
    </section>
  )
}

/** One user of the certificate: a link when the app has a page for it. */
function InUseBy({ arn }: { arn: string }) {
  const navigate = useNavigate()
  const link = inUseLink(arn)
  if (link.kind === "cloudfront") {
    return (
      <Button
        variant="link"
        className="h-auto px-0 font-mono text-xs"
        title={arn}
        onClick={() =>
          navigate({
            to: "/cloudfront/distributions/$distribution",
            params: { distribution: link.distribution },
          })
        }
      >
        CloudFront distribution {link.distribution}
      </Button>
    )
  }
  return <span className="break-all">{arn}</span>
}

/** The CNAME record that proves control of each name the certificate covers. */
function ValidationRecords({ certificate }: { certificate: AcmCertificateDetails }) {
  const validations = dnsRecords(certificate)
  if (validations.length === 0) {
    return null
  }
  return (
    <section aria-labelledby="validation-title" className="flex flex-col gap-3">
      <h2 id="validation-title" className="font-heading font-medium">
        DNS validation
      </h2>
      <p className="text-sm text-muted-foreground">
        Add these CNAME records to the DNS of each domain, and keep them there so ACM can renew the
        certificate.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Domain</TableHead>
            <TableHead>Record name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Value</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {validations.map((v) => (
            <TableRow key={v.domain}>
              <TableCell>{v.domain}</TableCell>
              <TableCell className="font-mono text-xs">
                <span className="inline-flex items-center gap-1">
                  {v.record?.name}
                  {v.record && (
                    <CopyButton text={v.record.name} what={`record name for ${v.domain}`} />
                  )}
                </span>
              </TableCell>
              <TableCell>{v.record?.type}</TableCell>
              <TableCell className="font-mono text-xs">
                <span className="inline-flex items-center gap-1">
                  {v.record?.value}
                  {v.record && (
                    <CopyButton text={v.record.value} what={`record value for ${v.domain}`} />
                  )}
                </span>
              </TableCell>
              <TableCell>
                <StatusBadge status={v.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}

/** The issued certificate and its chain, as PEM text. */
function CertificatePem({
  instance,
  certificate,
}: {
  instance: string
  certificate: AcmCertificateDetails
}) {
  const pem = useAcmCertificatePem(instance, certificate.id, certificate.arn)

  return (
    <section aria-labelledby="pem-title" className="flex flex-col gap-3">
      <h2 id="pem-title" className="font-heading font-medium">
        Certificate
      </h2>
      {pem.isPending && <Skeleton className="h-24" />}
      {pem.isError && <PemError error={pem.error} />}
      {pem.isSuccess && (
        <>
          <div className="flex items-center gap-1">
            <h3 className="text-sm font-medium">Certificate (PEM)</h3>
            <CopyButton text={pem.data.certificate} what="certificate (PEM)" />
          </div>
          <pre className="overflow-x-auto rounded-md border bg-muted p-3 font-mono text-xs">
            {pem.data.certificate}
          </pre>
          {pem.data.chain && (
            <>
              <div className="flex items-center gap-1">
                <h3 className="text-sm font-medium">Chain</h3>
                <CopyButton text={pem.data.chain} what="chain (PEM)" />
              </div>
              <pre className="overflow-x-auto rounded-md border bg-muted p-3 font-mono text-xs">
                {pem.data.chain}
              </pre>
            </>
          )}
        </>
      )}
    </section>
  )
}

/** Why there's no PEM text: the instance answers RequestInProgressException until it has one. */
function PemError({ error }: { error: Error }) {
  if (error instanceof EngineError && error.code === "RequestInProgressException") {
    return (
      <p className="text-sm text-muted-foreground">
        The certificate text isn't ready yet; it appears once the certificate is issued.
      </p>
    )
  }
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn't get the certificate</AlertTitle>
      <AlertDescription>{errorMessage(error)}</AlertDescription>
    </Alert>
  )
}
