import { useNavigate, useParams } from "@tanstack/react-router"

import type { HostedZoneDetails } from "@/api/route53/client"
import { useHostedZone } from "@/api/route53/queries"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { DeleteHostedZoneButton } from "./delete-hosted-zone-button"
import { RecordsTable } from "./records-table"
import { TestDnsAnswer } from "./test-dns-answer"

/** One hosted zone: its details, its records, and a DNS lookup to test them. */
export function HostedZonePage() {
  const instance = useHealthyInstance()
  const { zone } = useParams({ from: "/route53/$zone" })
  const navigate = useNavigate()
  const openZones = () => navigate({ to: "/route53" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="zone-title">
      <PageBreadcrumb crumbs={[{ label: "Route 53", onOpen: openZones }, { label: zone }]} />
      {instance ? (
        <ZoneView instance={instance} zone={zone} onDeleted={openZones} />
      ) : (
        <h1 id="zone-title" className="font-heading text-lg font-medium">
          {zone}
        </h1>
      )}
    </section>
  )
}

function ZoneView({
  instance,
  zone,
  onDeleted,
}: {
  instance: string
  zone: string
  onDeleted: () => void
}) {
  const details = useHostedZone(instance, zone)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open hosted zone {zone}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const z = details.data

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="zone-title" className="font-heading text-lg font-medium break-all">
            {z.name}
          </h1>
          <Badge variant="outline">{z.private ? "Private" : "Public"}</Badge>
        </div>
        <DeleteHostedZoneButton instance={instance} zone={z} onDeleted={onDeleted} />
      </div>
      <Details zone={z} />
      <RecordsTable instance={instance} zone={z.id} zoneName={z.name} />
      <TestDnsAnswer instance={instance} zone={z.id} zoneName={z.name} />
    </div>
  )
}

function Details({ zone }: { zone: HostedZoneDetails }) {
  const rows: { label: string; value: React.ReactNode }[] = [
    {
      label: "Hosted zone ID",
      value: (
        <span className="inline-flex items-center gap-1">
          <span className="font-mono text-xs">{zone.id}</span>
          <CopyButton text={zone.id} what="hosted zone ID" />
        </span>
      ),
    },
    { label: "Comment", value: zone.comment || "—" },
    { label: "Records", value: String(zone.recordCount) },
    {
      label: "Name servers",
      value:
        zone.nameServers.length > 0 ? (
          <span className="inline-flex items-start gap-1">
            <span>{zone.nameServers.join("\n")}</span>
            <CopyButton text={zone.nameServers.join("\n")} what="name servers" />
          </span>
        ) : (
          "—"
        ),
    },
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
            <dd className="min-w-0 break-words whitespace-pre-line">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
