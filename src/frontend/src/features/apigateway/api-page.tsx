import { useNavigate, useParams } from "@tanstack/react-router"

import type { ApiGatewayApi } from "@/api/apigateway/client"
import { useApiGatewayApi, useDeleteApiGatewayApi } from "@/api/apigateway/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage, formatDate } from "@/lib/format"
import { deleteApiDescription } from "./apis-page"
import { DeploymentsSection } from "./deployments-section"
import { IntegrationsSection } from "./integrations-section"
import { RoutesSection } from "./routes-section"
import { StagesSection } from "./stages-section"
import { TryItSection } from "./try-it-section"

/** The protocol this page edits; a WebSocket API is only shown. */
const httpProtocol = "HTTP"

/** One API: its details, routes, integrations, stages and deployments, and how to call it. */
export function ApiPage() {
  const instance = useHealthyInstance()
  const { api } = useParams({ from: "/apigateway/$api" })
  const navigate = useNavigate()
  const openApis = () => navigate({ to: "/apigateway" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="api-title">
      <PageBreadcrumb crumbs={[{ label: "API Gateway", onOpen: openApis }, { label: api }]} />
      {instance ? (
        <ApiView instance={instance} apiId={api} onDeleted={openApis} />
      ) : (
        <h1 id="api-title" className="font-heading text-lg font-medium">
          {api}
        </h1>
      )}
    </section>
  )
}

function ApiView({
  instance,
  apiId,
  onDeleted,
}: {
  instance: string
  apiId: string
  onDeleted: () => void
}) {
  const details = useApiGatewayApi(instance, apiId)
  const remove = useDeleteApiGatewayApi(instance)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open API {apiId}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const api = details.data

  async function deleteApi() {
    await remove.mutateAsync(apiId)
    onDeleted()
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="api-title" className="font-heading text-lg font-medium break-all">
            {api.name}
          </h1>
          <Badge variant="outline">{api.protocol}</Badge>
        </div>
        <ConfirmDelete
          what={`API ${api.name}`}
          description={deleteApiDescription}
          onConfirm={deleteApi}
        />
      </div>
      <Details api={api} />
      {api.protocol === httpProtocol ? (
        <>
          <RoutesSection instance={instance} apiId={apiId} />
          <IntegrationsSection instance={instance} apiId={apiId} />
          <StagesSection instance={instance} api={api} />
          <DeploymentsSection instance={instance} apiId={apiId} />
          <TryItSection instance={instance} api={api} />
        </>
      ) : (
        <Alert>
          <AlertTitle>Only HTTP APIs are edited here</AlertTitle>
          <AlertDescription>
            A {api.protocol} API's routes and integrations work differently. Change them in the
            generic console: Operations, then Open the generic console.
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}

/** What CORS allows, as one line per setting; "Off" while it is off. */
function corsSummary(api: ApiGatewayApi): string {
  if (!api.cors) {
    return "Off"
  }
  const lines = [`Origins: ${api.cors.allowOrigins.join(", ") || "none"}`]
  lines.push(`Methods: ${api.cors.allowMethods.join(", ") || "none"}`)
  lines.push(`Headers: ${api.cors.allowHeaders.join(", ") || "none"}`)
  return lines.join("\n")
}

function Details({ api }: { api: ApiGatewayApi }) {
  const rows = [
    { label: "API ID", value: api.id },
    { label: "Endpoint", value: api.endpoint || "—" },
    { label: "Description", value: api.description || "—" },
    { label: "CORS", value: corsSummary(api) },
    { label: "Created", value: formatDate(api.created) },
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
