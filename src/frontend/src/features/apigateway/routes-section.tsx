import type { ApiIntegration, ApiRoute } from "@/api/apigateway/client"
import { useApiIntegrations, useApiRoutes, useDeleteApiRoute } from "@/api/apigateway/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { integrationLabel } from "./labels"
import { RouteDialog } from "./route-dialog"

/** An API's routes, with add, edit and delete. */
export function RoutesSection({ instance, apiId }: { instance: string; apiId: string }) {
  const routes = useApiRoutes(instance, apiId)
  const integrations = useApiIntegrations(instance, apiId)
  const knownIntegrations = integrations.data ?? []

  let body: React.ReactNode
  if (routes.isPending) {
    body = <Skeleton className="h-8" />
  } else if (routes.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list routes</AlertTitle>
        <AlertDescription>{errorMessage(routes.error)}</AlertDescription>
      </Alert>
    )
  } else if (routes.data.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        No routes yet. Add an integration, then a route that sends requests to it.
      </p>
    )
  } else {
    body = (
      <Table aria-label="Routes">
        <TableHeader>
          <TableRow>
            <TableHead>Route</TableHead>
            <TableHead>Integration</TableHead>
            <TableHead>Authorization</TableHead>
            <TableHead className="w-20">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {routes.data.map((route) => (
            <RouteRow
              key={route.id}
              instance={instance}
              apiId={apiId}
              route={route}
              integrations={knownIntegrations}
            />
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="routes-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="routes-title" className="font-heading font-medium">
          Routes
        </h2>
        <RouteDialog instance={instance} apiId={apiId} integrations={knownIntegrations} />
      </div>
      {body}
    </section>
  )
}

function RouteRow({
  instance,
  apiId,
  route,
  integrations,
}: {
  instance: string
  apiId: string
  route: ApiRoute
  integrations: ApiIntegration[]
}) {
  const remove = useDeleteApiRoute(instance, apiId)
  const integration = integrations.find((i) => i.id === route.integrationId)

  let integrationText = "—"
  if (integration) {
    integrationText = integrationLabel(integration)
  } else if (route.integrationId) {
    integrationText = route.integrationId
  }

  return (
    <TableRow>
      <TableCell className="font-mono text-xs">{route.key}</TableCell>
      <TableCell className="text-xs break-all">{integrationText}</TableCell>
      <TableCell>{route.authorization}</TableCell>
      <TableCell>
        <span className="flex items-center gap-1">
          <RouteDialog
            instance={instance}
            apiId={apiId}
            integrations={integrations}
            route={route}
          />
          <ConfirmDelete
            what={`route ${route.key}`}
            onConfirm={() => remove.mutateAsync(route.id)}
          />
        </span>
      </TableCell>
    </TableRow>
  )
}
