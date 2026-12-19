import { useNavigate, useParams } from "@tanstack/react-router"
import { PowerIcon, PowerOffIcon } from "lucide-react"

import type { DistributionDetails } from "@/api/cloudfront/client"
import { useDistribution, useSetDistributionEnabled } from "@/api/cloudfront/queries"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { BehaviorsSection } from "./behaviors-section"
import { ConfigJson } from "./config-json"
import { DeleteDistributionButton } from "./delete-distribution-button"
import { InvalidationsSection } from "./invalidations-section"
import { DistributionEnabledBadge, DistributionStatusBadge } from "./labels"
import { OriginsSection } from "./origins-section"
import { TryItSection } from "./try-it-section"
import { WebAclDialog } from "./web-acl-dialog"

/** One distribution: its details, origins, cache behaviors and invalidations, and how to fetch from it. */
export function DistributionPage() {
  const instance = useHealthyInstance()
  const { distribution } = useParams({ from: "/cloudfront/distributions/$distribution" })
  const navigate = useNavigate()
  const openDistributions = () => navigate({ to: "/cloudfront/distributions" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="distribution-title">
      <PageBreadcrumb
        crumbs={[{ label: "CloudFront", onOpen: openDistributions }, { label: distribution }]}
      />
      {instance ? (
        <DistributionView instance={instance} id={distribution} onDeleted={openDistributions} />
      ) : (
        <h1 id="distribution-title" className="font-heading text-lg font-medium">
          {distribution}
        </h1>
      )}
    </section>
  )
}

function DistributionView({
  instance,
  id,
  onDeleted,
}: {
  instance: string
  id: string
  onDeleted: () => void
}) {
  const details = useDistribution(instance, id)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open distribution {id}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const distribution = details.data

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="distribution-title" className="font-mono text-lg font-medium break-all">
            {distribution.id}
          </h1>
          <DistributionStatusBadge status={distribution.status} />
          <DistributionEnabledBadge enabled={distribution.enabled} />
        </div>
        <div className="flex items-center gap-2">
          <EnableButton instance={instance} distribution={distribution} />
          <DeleteDistributionButton
            instance={instance}
            id={distribution.id}
            enabled={distribution.enabled}
            onDeleted={onDeleted}
          />
        </div>
      </div>
      <Details instance={instance} distribution={distribution} />
      <OriginsSection distribution={distribution} />
      <BehaviorsSection instance={instance} distribution={distribution} />
      <TryItSection distribution={distribution} />
      <InvalidationsSection instance={instance} id={distribution.id} />
      <ConfigJson instance={instance} id={distribution.id} />
    </div>
  )
}

/** Enables a disabled distribution, or disables an enabled one. */
function EnableButton({
  instance,
  distribution,
}: {
  instance: string
  distribution: DistributionDetails
}) {
  const setEnabled = useSetDistributionEnabled(instance, distribution.id)
  const next = !distribution.enabled
  const label = next ? "Enable" : "Disable"

  async function toggle() {
    try {
      await setEnabled.mutateAsync(next)
    } catch (err) {
      toast.error(`Couldn't ${label.toLowerCase()} distribution ${distribution.id}`, {
        description: errorMessage(err),
      })
      return
    }
    toast.success(`${next ? "Enabled" : "Disabled"} distribution ${distribution.id}`)
  }

  return (
    <Button
      variant="outline"
      aria-label={`${label} distribution ${distribution.id}`}
      disabled={setEnabled.isPending}
      onClick={toggle}
    >
      {next ? <PowerIcon data-icon="inline-start" /> : <PowerOffIcon data-icon="inline-start" />}
      {label}
    </Button>
  )
}

function Details({
  instance,
  distribution,
}: {
  instance: string
  distribution: DistributionDetails
}) {
  const copyable = (text: string, what: string) => (
    <span className="inline-flex items-center gap-1">
      <span className="font-mono text-xs break-all">{text}</span>
      <CopyButton text={text} what={what} />
    </span>
  )
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: "ID", value: copyable(distribution.id, "distribution's ID") },
    { label: "ARN", value: copyable(distribution.arn, "distribution's ARN") },
    { label: "Domain name", value: copyable(distribution.domainName, "domain name") },
    { label: "Comment", value: distribution.comment || "—" },
    { label: "Default root object", value: distribution.defaultRootObject || "—" },
    { label: "Price class", value: distribution.priceClass || "—" },
    { label: "Aliases", value: distribution.aliases.join("\n") || "None" },
    { label: "Last modified", value: formatDate(distribution.lastModified) },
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
        <dt className="text-muted-foreground">Web ACL</dt>
        <dd className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="break-all">{distribution.webAclId || "None"}</span>
          <WebAclDialog instance={instance} distribution={distribution} />
        </dd>
      </dl>
    </section>
  )
}
