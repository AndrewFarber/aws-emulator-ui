import { useNavigate, useParams } from "@tanstack/react-router"

import type { WafWebAcl } from "@/api/waf/client"
import { useWafWebAcl } from "@/api/waf/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { AssociationsSection } from "./associations-section"
import { DeleteWebAclButton } from "./delete-web-acl-button"
import { RulesSection } from "./rules-section"
import { SampledRequests } from "./sampled-requests"
import { scopeLabel } from "./scope-select"

/** One web ACL: its details, its rules, what it's in front of, and what it sampled. */
export function WebAclPage() {
  const instance = useHealthyInstance()
  const { acl } = useParams({ from: "/waf/acls/$acl" })
  const navigate = useNavigate()
  const openAcls = () => navigate({ to: "/waf/acls" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="acl-title">
      <PageBreadcrumb crumbs={[{ label: "WAF", onOpen: openAcls }, { label: acl }]} />
      {instance ? (
        <AclView instance={instance} id={acl} onDeleted={openAcls} />
      ) : (
        <h1 id="acl-title" className="font-heading text-lg font-medium">
          {acl}
        </h1>
      )}
    </section>
  )
}

function AclView({
  instance,
  id,
  onDeleted,
}: {
  instance: string
  id: string
  onDeleted: () => void
}) {
  const details = useWafWebAcl(instance, id)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open web ACL {id}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const acl = details.data

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="acl-title" className="font-heading text-lg font-medium break-all">
            {acl.name}
          </h1>
          <Badge variant="outline">{scopeLabel(acl.scope)}</Badge>
        </div>
        <DeleteWebAclButton instance={instance} acl={acl} onDeleted={onDeleted} />
      </div>
      <Details acl={acl} />
      <RulesSection instance={instance} acl={acl} />
      <AssociationsSection instance={instance} acl={acl} />
      <SampledRequests instance={instance} acl={acl} />
    </div>
  )
}

function Details({ acl }: { acl: WafWebAcl }) {
  const rows = [
    { label: "ARN", value: acl.arn },
    { label: "ID", value: acl.id },
    { label: "Description", value: acl.description || "—" },
    { label: "Default action", value: acl.defaultAction },
    { label: "Capacity used", value: `${acl.capacity} WCUs` },
    { label: "Label namespace", value: acl.labelNamespace || "—" },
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
      </dl>
    </section>
  )
}
